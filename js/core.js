/* Lecture Notebook core: text alignment, LaTeX generation, note syntax.
   Pure functions, no DOM. Exposed as window.AnnCore (browser) or module.exports (node). */
(function (root) {
'use strict';

// ---------------------------------------------------------------- letters
const GREEK = {alpha:'α',beta:'β',gamma:'γ',delta:'δ',epsilon:'ε',varepsilon:'ε',zeta:'ζ',eta:'η',theta:'θ',vartheta:'θ',iota:'ι',kappa:'κ',lambda:'λ',mu:'μ',nu:'ν',xi:'ξ',pi:'π',varpi:'π',rho:'ρ',varrho:'ρ',sigma:'σ',varsigma:'σ',tau:'τ',upsilon:'υ',phi:'φ',varphi:'φ',chi:'χ',psi:'ψ',omega:'ω',
  Gamma:'γ',Delta:'δ',Theta:'θ',Lambda:'λ',Xi:'ξ',Pi:'π',Sigma:'σ',Upsilon:'υ',Phi:'φ',Psi:'ψ',Omega:'ω',ell:'l'};
const NAMED_OPS = new Set(['log','ln','exp','sin','cos','tan','lim','max','min','sup','inf','det','Pr','arg','deg','dim','ker','liminf','limsup','gcd','arcsin','arccos','arctan','sinh','cosh','tanh','sec','csc','cot']);
const VARIANTS = {'ϕ':'φ','ϑ':'θ','ϵ':'ε','ϖ':'π','ϱ':'ρ','ς':'σ','ı':'i','ȷ':'j'};
function normChar(ch) {
  let s = ch.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let out = '';
  for (const c of s) {
    const v = VARIANTS[c] || c;
    if (/[\p{L}\p{N}]/u.test(v)) out += v;
  }
  return out;
}
function lettersOf(str) { let o = ''; for (const ch of str) o += normChar(ch); return o; }

// commands whose brace args are not typeset text
const SKIPARGS = {label:1,ref:1,eqref:1,pageref:1,cite:1,hspace:1,'hspace*':1,vspace:1,'vspace*':1,setlength:2,addtolength:2,includegraphics:1,input:1,include:1,url:1,href:1,color:1,textcolor:1,colorbox:1,fcolorbox:2,definecolor:3,colorlet:2,setcounter:2,addtocounter:2,newcommand:2,renewcommand:2,providecommand:2,hypersetup:1,rule:2,raisebox:1,phantom:1,hphantom:1,vphantom:1,ding:1,sethlcolor:1,usepackage:1,thispagestyle:1,pagestyle:1,bibliography:1,bibliographystyle:1,linewidth:0};
const MATH_ENVS = new Set(['equation','equation*','align','align*','gather','gather*','multline','multline*','eqnarray','eqnarray*','displaymath','flalign','flalign*','alignat','alignat*']);
const NOHL_ENVS = new Set(['tikzpicture','tabular','tabular*','array','figure','verbatim','lstlisting']);
const PROTECT_CMDS = new Set(['lec','section','subsection','subsubsection','section*','subsection*','paragraph','title','author','date','caption','texorpdfstring']);

function readBraceGroup(tex, i) { // tex[i] === '{' ; returns index after matching '}'
  let d = 0;
  for (let j = i; j < tex.length; j++) {
    const c = tex[j];
    if (c === '\\') { j++; continue; }
    if (c === '%') { while (j < tex.length && tex[j] !== '\n') j++; continue; }
    if (c === '{') d++;
    else if (c === '}') { d--; if (d === 0) return j + 1; }
  }
  return tex.length;
}
function skipSpaces(tex, i) { while (i < tex.length && (tex[i] === ' ' || tex[i] === '\t')) i++; return i; }
function readOptArg(tex, i) { // '[' ... ']'
  let d = 0;
  for (let j = i; j < tex.length; j++) {
    if (tex[j] === '\\') { j++; continue; }
    if (tex[j] === '[') d++; else if (tex[j] === ']') { d--; if (d === 0) return j + 1; }
  }
  return tex.length;
}
function readCmd(tex, i) { // tex[i]==='\\' -> {name, end}
  let j = i + 1;
  if (j < tex.length && /[A-Za-z@]/.test(tex[j])) {
    while (j < tex.length && /[A-Za-z@]/.test(tex[j])) j++;
    if (tex[j] === '*') j++;
  } else j++;
  return { name: tex.slice(i + 1, j), end: j };
}

// Parse simple macro definitions: \newcommand{\X}{body} / \renewcommand / \providecommand / \DeclareMathOperator
function parseMacros(tex) {
  const m = {};
  const re = /\\(?:newcommand|renewcommand|providecommand|DeclareMathOperator)\*?\s*\{?\\([A-Za-z]+)\}?\s*(\[\d\])?/g;
  let r;
  while ((r = re.exec(tex))) {
    if (r[2]) continue; // macros with args: skip
    let i = skipSpaces(tex, re.lastIndex);
    if (tex[i] !== '{') continue;
    const e = readBraceGroup(tex, i);
    m[r[1]] = tex.slice(i + 1, e - 1);
  }
  return m;
}

// Build the letter stream of the document body with offsets and region info.
function buildTexStream(tex) {
  const macros = parseMacros(tex.slice(0, Math.max(0, tex.indexOf('\\begin{document}'))));
  const macroLetters = {};
  const docStart = tex.indexOf('\\begin{document}');
  const start = docStart >= 0 ? docStart + '\\begin{document}'.length : 0;
  const endDoc = tex.lastIndexOf('\\end{document}');
  const stop = endDoc >= 0 ? endDoc : tex.length;
  const chars = [], offs = [];
  const inlineMath = [], displayMath = [], noHL = [], envs = [];
  function letterOfMacro(name, depth) {
    if (macroLetters[name] !== undefined) return macroLetters[name];
    macroLetters[name] = '';
    const sub = scan(macros[name], 0, macros[name].length, null, depth + 1);
    macroLetters[name] = sub;
    return sub;
  }
  // scan returns letters (when rec==null) or pushes into chars/offs (rec=true at top level)
  function scan(src, a, b, top, depth) {
    let acc = '';
    const emit = (s, off) => { if (!s) return; if (top) { for (const c of s) { chars.push(c); offs.push(off); } } else acc += s; };
    let i = a;
    let mathOpen = null; // {s, kind}
    while (i < b) {
      const c = src[i];
      if (c === '%') { while (i < b && src[i] !== '\n') i++; continue; }
      if (c === '$') {
        const dbl = src[i + 1] === '$';
        if (mathOpen && mathOpen.cmd) { i++; continue; } // $..$ inside \text{} of a \[..\] display
        if (!mathOpen) { mathOpen = { s: i, kind: dbl ? 'D' : 'I' }; i += dbl ? 2 : 1; continue; }
        const e = i + (dbl ? 2 : 1);
        if (top) (mathOpen.kind === 'D' ? displayMath : inlineMath).push({ s: mathOpen.s, e });
        mathOpen = null; i = e; continue;
      }
      if (c === '\\') {
        const { name, end } = readCmd(src, i);
        if (name === '[' || name === '(') { mathOpen = { s: i, kind: name === '[' ? 'D' : 'I', cmd: true }; i = end; continue; }
        if (name === ']' || name === ')') { if (top && mathOpen) (name === ']' ? displayMath : inlineMath).push({ s: mathOpen.s, e: end }); mathOpen = null; i = end; continue; }
        if (name === 'begin' || name === 'end') {
          let j = skipSpaces(src, end);
          if (src[j] === '{') {
            const ge = readBraceGroup(src, j); const env = src.slice(j + 1, ge - 1);
            if (top) envs.push({ kind: name, env, s: i, e: ge });
            if (name === 'begin' && (MATH_ENVS.has(env) || NOHL_ENVS.has(env))) {
              const closeTag = '\\end{' + env + '}';
              const ce = src.indexOf(closeTag, ge);
              const fin = ce < 0 ? b : ce + closeTag.length;
              if (MATH_ENVS.has(env)) { if (top) displayMath.push({ s: i, e: fin }); emit(lettersOfTex(src.slice(ge, ce < 0 ? b : ce)), i); }
              else if (top) noHL.push({ s: i, e: fin });
              if (top) envs.push({ kind: 'end', env, s: ce < 0 ? b : ce, e: fin });
              i = fin; continue;
            }
            i = ge; continue;
          }
          i = end; continue;
        }
        if (PROTECT_CMDS.has(name) && top) {
          let j = skipSpaces(src, end); let s0 = i;
          while (src[j] === '{' || src[j] === '[') { j = src[j] === '{' ? readBraceGroup(src, j) : readOptArg(src, j); j = skipSpaces(src, j); }
          noHL.push({ s: s0, e: j });
          // still emit letters (titles appear in the PDF)
          emit(scan(src, end, j, null, depth + 1), i);
          i = j; continue;
        }
        if (SKIPARGS[name] !== undefined) {
          let j = skipSpaces(src, end); let n = SKIPARGS[name]; if (name === 'textcolor' || name === 'colorbox') n = 1;
          if (src[j] === '[') j = readOptArg(src, j);
          for (let k = 0; k < n; k++) { j = skipSpaces(src, j); if (src[j] === '{') j = readBraceGroup(src, j); else break; }
          i = j; continue;
        }
        if (GREEK[name]) { emit(GREEK[name], i); i = end; continue; }
        if (NAMED_OPS.has(name)) { emit(name.toLowerCase(), i); i = end; continue; }
        if (macros[name] !== undefined && depth < 4) { emit(letterOfMacro(name, depth), i); i = end; continue; }
        i = end; continue; // other commands: no letters
      }
      if (c === '{' || c === '}' || c === '&' || c === '~' || c === '^' || c === '_') { i++; continue; }
      const cp = src.codePointAt(i); const ch = String.fromCodePoint(cp);
      emit(normChar(ch), i); i += ch.length;
    }
    return acc;
  }
  function lettersOfTex(s) { return scan(s, 0, s.length, null, 1); }
  scan(tex, start, stop, true, 0);
  // env depth intervals
  const stack = [], envRanges = [];
  for (const e of envs) {
    if (e.env === 'document') continue;
    if (e.kind === 'begin') stack.push(e);
    else { for (let k = stack.length - 1; k >= 0; k--) if (stack[k].env === e.env) { const b = stack.splice(k)[0]; envRanges.push({ s: b.s, e: e.e, env: e.env, depth: k }); break; } }
  }
  return { text: chars.join(''), offs, inlineMath, displayMath, noHL, envRanges, bodyStart: start, bodyEnd: stop };
}

// ---------------------------------------------------------------- alignment
// Smith–Waterman of S (needle, with quote region [qs,qe)) inside T window.
function swAlign(S, T, t0, t1) {
  const n = S.length, m = t1 - t0;
  if (!n || m <= 0) return null;
  const MATCH = 2, MIS = -1, GAP = -1;
  const H = new Int32Array((n + 1) * (m + 1));
  const W = m + 1; let best = 0, bi = 0, bj = 0;
  for (let i = 1; i <= n; i++) {
    const si = S.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const d = H[(i - 1) * W + j - 1] + (si === T.charCodeAt(t0 + j - 1) ? MATCH : MIS);
      const u = H[(i - 1) * W + j] + GAP, l = H[i * W + j - 1] + GAP;
      let v = d > u ? d : u; if (l > v) v = l; if (v < 0) v = 0;
      H[i * W + j] = v;
      if (v > best) { best = v; bi = i; bj = j; }
    }
  }
  const pairs = []; let i = bi, j = bj;
  while (i > 0 && j > 0 && H[i * W + j] > 0) {
    const v = H[i * W + j];
    const d = H[(i - 1) * W + j - 1] + (S.charCodeAt(i - 1) === T.charCodeAt(t0 + j - 1) ? MATCH : MIS);
    if (v === d) { if (S.charCodeAt(i - 1) === T.charCodeAt(t0 + j - 1)) pairs.push([i - 1, t0 + j - 1]); i--; j--; }
    else if (v === H[(i - 1) * W + j] + GAP) i--;
    else j--;
  }
  pairs.reverse();
  return { score: best, pairs };
}
function makeIndex(T, k) {
  const idx = new Map();
  for (let i = 0; i + k <= T.length; i++) {
    const g = T.substr(i, k); let a = idx.get(g);
    if (!a) idx.set(g, a = []);
    if (a.length < 400) a.push(i);
  }
  return idx;
}
// Find quote (with optional context) in stream. Returns {s,e,score,cover} in stream index space.
function locate(stream, quote, prefix, suffix, hintFrac) {
  const K = 5;
  if (!stream._idx) stream._idx = makeIndex(stream.text, K);
  const q = lettersOf(quote || '');
  if (!q.length) return null;
  const pre = lettersOf(prefix || '').slice(-40), suf = lettersOf(suffix || '').slice(0, 40);
  const S = pre + q + suf, qs = pre.length, qe = pre.length + q.length;
  const T = stream.text, votes = new Map();
  const step = S.length > 300 ? 2 : 1;
  for (let j = 0; j + K <= S.length; j += step) {
    const hits = stream._idx.get(S.substr(j, K));
    if (!hits || hits.length > 60) continue;
    const w = (j >= qs && j < qe) ? 2 : 1;
    for (const p of hits) { const b = Math.floor((p - j) / 40); votes.set(b, (votes.get(b) || 0) + w); }
  }
  let cands = [...votes.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!cands.length) {
    if (q.length < K) { // short quote: try direct search
      const p = T.indexOf(q); if (p >= 0) return { s: p, e: p + q.length, score: 1, cover: 1 };
    }
    return null;
  }
  let best = null;
  for (const [b] of cands) {
    const t0 = Math.max(0, b * 40 - 80), t1 = Math.min(T.length, b * 40 + S.length + 120);
    const r = swAlign(S, T, t0, t1);
    if (!r || !r.pairs.length) continue;
    const inQ = r.pairs.filter(p => p[0] >= qs && p[0] < qe);
    if (!inQ.length) continue;
    const cover = inQ.length / q.length;
    let sc = r.score + cover * 10;
    if (hintFrac != null) sc -= Math.abs(inQ[0][1] / T.length - hintFrac) * 30;
    if (!best || sc > best.sc) best = { sc, s: inQ[0][1], e: inQ[inQ.length - 1][1] + 1, score: r.score, cover };
  }
  if (!best || best.cover < 0.45) return null;
  return best;
}

// ---------------------------------------------------------------- LaTeX generation
function inSpan(spans, p) { for (const sp of spans) if (p > sp.s && p < sp.e) return sp; return null; }
function isLetter(c) { return !!c && /[\p{L}\p{N}]/u.test(c); }

function texSpanFor(tex, st, ann) {
  const r = locate(st, ann.quote, ann.prefix, ann.suffix, ann.hint);
  if (!r) return null;
  let s = st.offs[r.s], e = st.offs[r.e - 1] + 1;
  // snap to math / word boundaries
  let m = inSpan(st.inlineMath, s) || (st.inlineMath.find(x => x.s === s));
  if (m) s = m.s; else { while (s > 0 && isLetter(tex[s - 1]) && tex[s - 1] !== '\\') s--; if (tex[s - 1] === '\\') { /* inside command name */ while (s > 0 && tex[s] !== '\\') s--; } }
  m = inSpan(st.inlineMath, e) || st.inlineMath.find(x => x.e - 1 === e - 1 && x.s < e);
  if (m) e = Math.max(e, m.e); else { while (e < tex.length && isLetter(tex[e])) e++; }
  // a command like \lambda emitted at its backslash: extend over its name
  if (tex[e - 1] === '\\') { while (e < tex.length && /[A-Za-z]/.test(tex[e])) e++; }
  return { s, e, cover: r.cover };
}

const DESCEND = new Set(['textbf','textit','emph','textsc','textsf','textup','textmd','textnormal','footnote','textsl']);
function wrapRange(tex, s, e, color, st) {
  let out = '', run = '', i = s;
  const flush = () => {
    if (!run) return;
    if (/\p{L}/u.test(run)) {
      const m = run.match(/^(\s*)([\s\S]*?)(\s*)$/);
      out += m[1] + '\\uhl[' + color + ']{' + m[2] + '}' + m[3];
    } else out += run;
    run = '';
  };
  const copyTo = (j) => { flush(); out += tex.slice(i, j); i = j; };
  const spanAt = (arr) => arr.find(x => x.s === i);
  while (i < e) {
    const c = tex[i];
    const block = st.displayMath.find(x => x.s <= i && i < x.e) || st.noHL.find(x => x.s <= i && i < x.e);
    if (block && block.s === i && tex.startsWith('\\[', i) && block.e <= e) {
      flush(); const inner = tex.slice(i + 2, block.e - 2);
      out += '\\[' + '\\uhlm[' + color + ']{$\\displaystyle ' + inner.trim() + '$}' + '\\]'; i = block.e; continue;
    }
    if (block) { copyTo(Math.min(block.e, e)); continue; }
    const im = spanAt(st.inlineMath);
    if (im) { flush(); out += '\\uhlm[' + color + ']{' + tex.slice(im.s, im.e) + '}'; i = im.e; continue; }
    if (c === '%') { let j = tex.indexOf('\n', i); if (j < 0 || j > e) j = e; copyTo(j); continue; }
    if (c === '\n' && /^\n[ \t]*\n/.test(tex.slice(i, i + 40))) { const mm = tex.slice(i).match(/^\n[ \t]*\n\s*/); copyTo(Math.min(e, i + mm[0].length)); continue; }
    if (c === '\\') {
      const { name, end } = readCmd(tex, i);
      if (DESCEND.has(name)) { let j = skipSpaces(tex, end); if (tex[j] === '{') j++; copyTo(Math.min(j, e)); continue; }
      if (name === 'textcolor') { let j = skipSpaces(tex, end); if (tex[j] === '{') j = readBraceGroup(tex, j); if (tex[j] === '{') j++; copyTo(Math.min(j, e)); continue; }
      if (/^[A-Za-z@]/.test(name) && !DESCEND.has(name)) {
        // copy command plus any immediately following brace/opt args verbatim
        let j = end;
        for (;;) { const k = skipSpaces(tex, j); if (tex[k] === '{') j = readBraceGroup(tex, k); else if (tex[k] === '[' && (name === 'item' || name === 'begin' || SKIPARGS[name] !== undefined)) j = readOptArg(tex, k); else break; }
        copyTo(Math.min(j, e)); continue;
      }
      // \\, \, \; \% \& etc.
      if (name === '%' || name === '&' || name === '#' || name === '_' || name === '$' || name === "'" || name === '`' || name === '"' || name === '^' || name === '~') {
        // accent / escaped char: keep inside the run when followed by a letter, else break the run
        if (/^['`"^~]$/.test(name)) { run += tex.slice(i, end); i = end; continue; }
        copyTo(end); continue;
      }
      copyTo(end); continue;
    }
    if (c === '{' || c === '}' || c === '&' || c === '$') { copyTo(i + 1); continue; }
    run += c; i++;
  }
  flush();
  return out;
}

function paragraphEnd(tex, st, p) {
  // outermost environment containing p -> after its \end
  let outer = null;
  for (const r of st.envRanges) if (r.s < p && p < r.e && (!outer || r.s < outer.s)) outer = r;
  if (outer) p = outer.e;
  const dm = st.displayMath.find(x => x.s < p && p < x.e); if (dm) p = dm.e;
  const rest = tex.slice(p, st.bodyEnd);
  const re = /\n[ \t]*\n|\n(?=[ \t]*\\(?:begin|lec|section|subsection|clearpage|newpage)\b)/g;
  let m;
  while ((m = re.exec(rest))) {
    const q = p + m.index;
    // must not be inside an environment
    if (!st.envRanges.some(r => r.s < q && q < r.e)) return q;
    const inner = st.envRanges.filter(r => r.s < q && q < r.e).sort((a, b) => a.s - b.s)[0];
    re.lastIndex = inner.e - p;
  }
  return st.bodyEnd;
}

const PREAMBLE_BLOCK = String.raw`
% ==================== Lecture Notebook: support for your highlights and notes ====================
\makeatletter
\@ifpackageloaded{xcolor}{}{\usepackage{xcolor}}
\@ifpackageloaded{soul}{}{\usepackage{soul}}
\@ifpackageloaded{tcolorbox}{\tcbuselibrary{skins,breakable}}{\usepackage[most]{tcolorbox}}
\@ifpackageloaded{amssymb}{}{\usepackage{amssymb}}
\makeatother
\definecolor{hl-yellow}{HTML}{FCE38A}
\definecolor{hl-green}{HTML}{BFE6B3}
\definecolor{hl-pink}{HTML}{FDBDD0}
\definecolor{hl-blue}{HTML}{BFDDFB}
\definecolor{unote}{HTML}{7A3E9D}
\newcommand{\uhl}[2][yellow]{{\sethlcolor{hl-#1}\hl{#2}}}
\newcommand{\uhlm}[2][yellow]{{\setlength{\fboxsep}{0.6pt}\colorbox{hl-#1}{#2}}}
\newtcolorbox{usernote}{enhanced,breakable,colback=unote!5,colframe=unote!75,boxrule=0.4pt,arc=2pt,
  left=4pt,right=4pt,top=3pt,bottom=3pt,fontupper=\small,
  before upper={\textcolor{unote}{\textbf{My note.}}\ }}
\providecommand{\E}{\mathbb{E}}\providecommand{\R}{\mathbb{R}}\providecommand{\N}{\mathbb{N}}
\providecommand{\Z}{\mathbb{Z}}\providecommand{\Q}{\mathbb{Q}}\providecommand{\C}{\mathbb{C}}
\providecommand{\PP}{\mathbb{P}}\providecommand{\iid}{\overset{\text{iid}}{\sim}}
\providecommand{\indep}{\perp\!\!\!\perp}\providecommand{\eqd}{\overset{d}{=}}
\providecommand{\Var}{\mathrm{Var}}\providecommand{\Cov}{\mathrm{Cov}}\providecommand{\Corr}{\mathrm{Corr}}
% ====================================================================================================
`;

function escComment(s) { return String(s || '').replace(/[\r\n]+/g, ' ').slice(0, 120); }

function generate(baseTex, anns, opts) {
  opts = opts || {};
  const st = buildTexStream(baseTex);
  const report = {};
  const edits = []; // {s,e,text}
  // 1) locate everything
  const located = [];
  for (const a of anns) {
    if (a.deleted) continue;
    let sp = (a.quote ? texSpanFor(baseTex, st, a) : null);
    if (!sp && a.prefix) { // fall back on the text just before the annotation
      const pre = texSpanFor(baseTex, st, { quote: a.prefix.slice(-80), prefix: '', suffix: a.quote, hint: a.hint });
      if (pre) {
        const p = pre.e;
        if (a.kind === 'note') sp = { s: p, e: p, cover: 0, fallback: true };
        else { const dm = st.displayMath.find(x => x.s >= p && x.s - p < 40); if (dm) sp = { s: dm.s, e: dm.e, cover: 0, fallback: true }; }
      }
    }
    if (sp) for (const x of st.displayMath) if (x.s < sp.e && sp.s < x.e) { sp.s = Math.min(sp.s, x.s); sp.e = Math.max(sp.e, x.e); }
    report[a.id] = sp ? { ok: true, s: sp.s, e: sp.e, cover: sp.cover } : { ok: false };
    if (sp) located.push({ a, sp });
  }
  // 2) highlight spans, clipped to be disjoint
  const hls = located.filter(x => x.a.kind === 'highlight' || (x.a.kind === 'note' && x.a.highlight)).sort((x, y) => x.sp.s - y.sp.s);
  let covered = -1;
  for (const { a, sp } of hls) {
    let s = Math.max(sp.s, covered), e = sp.e;
    if (s >= e) continue;
    // keep math spans whole
    const m1 = st.inlineMath.find(x => x.s < s && s < x.e); if (m1) s = m1.e;
    if (s >= e) continue;
    const color = ['yellow','green','pink','blue'].includes(a.color) ? a.color : 'yellow';
    edits.push({ s, e, text: wrapRange(baseTex, s, e, color, st), kind: 'hl', id: a.id });
    covered = e;
  }
  // 3) notes
  const notes = located.filter(x => x.a.kind === 'note').sort((x, y) => (x.sp.e - y.sp.e) || ((x.a.created || '') < (y.a.created || '') ? -1 : 1));
  for (const { a, sp } of notes) {
    let p = paragraphEnd(baseTex, st, sp.e);
    for (const ed of edits) if (ed.kind === 'hl' && ed.s < p && p < ed.e) p = paragraphEnd(baseTex, st, ed.e);
    const body = noteToLatex(a.body || '');
    const text = '\n\n%% >>> note ' + a.id + ' (on: ' + escComment(a.quote) + ')\n\\begin{usernote}\n' + body + '\n\\end{usernote}\n%% <<< note ' + a.id;
    edits.push({ s: p, e: p, text, kind: 'note', id: a.id });
  }
  // unplaced notes -> appendix at the end of the body
  const unplaced = anns.filter(a => !a.deleted && a.kind === 'note' && !report[a.id].ok);
  if (unplaced.length) {
    let t = '\n\n\\section*{Notes I could not place}\n';
    for (const a of unplaced) t += '\n%% >>> note ' + a.id + '\n\\begin{usernote}\n' + noteToLatex(a.body || '') + '\n\\end{usernote}\n%% <<< note ' + a.id + '\n';
    edits.push({ s: st.bodyEnd, e: st.bodyEnd, text: t, kind: 'note', id: '_unplaced' });
  }
  // 4) apply edits back to front; ties keep creation order
  edits.forEach((ed, k) => { ed.ord = k; });
  edits.sort((x, y) => (y.s - x.s) || (y.ord - x.ord));
  let out = baseTex;
  for (const ed of edits) out = out.slice(0, ed.s) + ed.text + out.slice(ed.e);
  // output positions (ascending pass)
  const asc = edits.slice().sort((x, y) => (x.s - y.s) || (x.ord - y.ord));
  let delta = 0;
  for (const ed of asc) { ed.outS = ed.s + delta; ed.outE = ed.outS + ed.text.length; delta += ed.text.length - (ed.e - ed.s); }
  // 5) preamble block + embedded records
  const di = out.indexOf('\\begin{document}');
  if (di >= 0 && opts.preamble !== false) {
    out = out.slice(0, di) + PREAMBLE_BLOCK + '\n' + out.slice(di);
    for (const ed of edits) if (ed.outS >= di) { ed.outS += PREAMBLE_BLOCK.length + 1; ed.outE += PREAMBLE_BLOCK.length + 1; }
  }
  if (opts.embed !== false) {
    out = out.replace(/\s*$/, '\n') + '\n% ---- Lecture Notebook records (ignored by LaTeX; lets the tool rebuild your annotations) ----\n';
    for (const a of anns) if (!a.deleted) {
      const rec = { id: a.id, kind: a.kind, color: a.color, quote: a.quote, prefix: a.prefix, suffix: a.suffix, body: a.body, page: a.page, rects: a.rects, highlight: a.highlight, created: a.created };
      out += '% @ann ' + JSON.stringify(rec).replace(/\n/g, '\\n') + '\n';
    }
  }
  return { tex: out, report, edits: edits.map(e => ({ id: e.id, kind: e.kind, s: e.s, outS: e.outS, outE: e.outE })) };
}
function parseEmbedded(tex) {
  const out = [];
  for (const line of tex.split('\n')) if (line.startsWith('% @ann ')) { try { out.push(JSON.parse(line.slice(7))); } catch (e) {} }
  return out;
}

// ---------------------------------------------------------------- note syntax (typst-flavoured)
const SYM = {
  '->':'\\to','-->':'\\longrightarrow','<-':'\\leftarrow','<->':'\\leftrightarrow','=>':'\\Rightarrow','==>':'\\implies','<=>':'\\iff','<==>':'\\iff','|->':'\\mapsto',
  '<=':'\\le','>=':'\\ge','!=':'\\ne','=<':'\\le','~~':'\\approx','~':'\\sim','+-':'\\pm','-+':'\\mp','...':'\\dots','<<':'\\ll','>>':'\\gg','||':'\\|',':=':'\\coloneqq','*':'\\cdot',"'":"'",
  '–':'-','—':'-','→':'\\to','←':'\\leftarrow','⇒':'\\Rightarrow','⇔':'\\iff','↦':'\\mapsto','≤':'\\le','≥':'\\ge','≠':'\\ne','≈':'\\approx','∼':'\\sim','±':'\\pm','∞':'\\infty','∈':'\\in','∉':'\\notin','⊂':'\\subset','⊆':'\\subseteq','⊇':'\\supseteq','∪':'\\cup','∩':'\\cap','∅':'\\emptyset','∀':'\\;\\forall','∃':'\\;\\exists','∂':'\\partial','∇':'\\nabla','∑':'\\sum','∏':'\\prod','∫':'\\int','√':'\\sqrt','·':'\\cdot','×':'\\times','⊥':'\\perp','⫫':'\\indep','…':'\\dots','≡':'\\equiv','⟨':'\\langle ','⟩':'\\rangle ','∝':'\\propto','′':"'",'⊔':'\\sqcup','∘':'\\circ','∣':'\\mid',
};
const WORDS = {
  oo:'\\infty',infinity:'\\infty',infty:'\\infty',el:'\\ell',gradient:'\\nabla',grad:'\\nabla',cong:'\\equiv',inf:'\\inf',sup:'\\sup',lim:'\\lim',liminf:'\\liminf',limsup:'\\limsup',max:'\\max',min:'\\min',argmax:'\\operatorname*{arg\\,max}',argmin:'\\operatorname*{arg\\,min}',
  sum:'\\sum',prod:'\\prod',integral:'\\int',int:'\\int',iint:'\\iint',oint:'\\oint',
  log:'\\log',ln:'\\ln',exp:'\\exp',sin:'\\sin',cos:'\\cos',tan:'\\tan',det:'\\det',
  in:'\\in',notin:'\\notin',subset:'\\subset',subseteq:'\\subseteq',supset:'\\supset',supseteq:'\\supseteq',union:'\\cup',cup:'\\cup',inter:'\\cap',cap:'\\cap',bigunion:'\\bigcup',biginter:'\\bigcap',
  setminus:'\\setminus',nothing:'\\emptyset',emptyset:'\\emptyset',empty:'\\emptyset',forall:'\\forall',exists:'\\exists',partial:'\\partial',nabla:'\\nabla',
  dot:'\\cdot',cdot:'\\cdot',ldots:'\\ldots',times:'\\times',xx:'\\times',div:'\\div',circ:'\\circ',compose:'\\circ',
  sim:'\\sim',approx:'\\approx',equiv:'\\equiv',prop:'\\propto',propto:'\\propto',perp:'\\perp',indep:'\\indep',iid:'\\iid',eqd:'\\eqd',
  le:'\\le',ge:'\\ge',lt:'<',gt:'>',ne:'\\ne',neq:'\\ne',leq:'\\le',geq:'\\ge',mid:'\\mid',given:'\\mid',
  and:'\\text{ and }',or:'\\text{ or }',if:'\\text{ if }',for:'\\text{ for }',on:'\\text{ on }',then:'\\text{ then }',when:'\\text{ when }',where:'\\text{ where }',with:'\\text{ with }',is:'\\text{ is }',are:'\\text{ are }',as:'\\text{ as }',otherwise:'\\text{ otherwise }',since:'\\text{ since }',hence:'\\text{ hence }',so:'\\text{ so }',all:'\\text{ all }',
  RR:'\\R',NN:'\\N',ZZ:'\\Z',QQ:'\\Q',CC:'\\mathbb{C}',EE:'\\E',PP:'\\mathbb{P}',
  Var:'\\Var',Cov:'\\Cov',Corr:'\\Corr',
  Expo:'\\mathrm{Expo}',Pois:'\\mathrm{Pois}',Bern:'\\mathrm{Bern}',Bin:'\\mathrm{Bin}',Unif:'\\mathrm{Unif}',Beta:'\\mathrm{Beta}',Geom:'\\mathrm{Geom}',NBin:'\\mathrm{NBin}',Cauchy:'\\mathrm{Cauchy}',Logistic:'\\mathrm{Logistic}',Laplace:'\\mathrm{Laplace}',
  quad:'\\quad',qquad:'\\qquad',qed:'\\square',square:'\\square',dots:'\\dots',cdots:'\\cdots',star:'\\star',ell:'\\ell',hbar:'\\hbar',
  alpha:'\\alpha',beta:'\\beta',gamma:'\\gamma',delta:'\\delta',epsilon:'\\varepsilon',eps:'\\varepsilon',zeta:'\\zeta',eta:'\\eta',theta:'\\theta',iota:'\\iota',kappa:'\\kappa',lambda:'\\lambda',mu:'\\mu',nu:'\\nu',xi:'\\xi',pi:'\\pi',rho:'\\rho',sigma:'\\sigma',tau:'\\tau',upsilon:'\\upsilon',phi:'\\varphi',chi:'\\chi',psi:'\\psi',omega:'\\omega',
  Gamma:'\\Gamma',Delta:'\\Delta',Theta:'\\Theta',Lambda:'\\Lambda',Xi:'\\Xi',Pi:'\\Pi',Sigma:'\\Sigma',Phi:'\\Phi',Psi:'\\Psi',Omega:'\\Omega',
};
const FUNCS = { sqrt: 1, root: 2, frac: 2, binom: 2, hat: 1, bar: 1, tilde: 1, vec: 1, overline: 1, underline: 1, abs: 1, norm: 1, floor: 1, ceil: 1, cal: 1, bb: 1, bold: 1, upright: 1, text: 1, ind: 1, indicator: 1, cases: -1, mat: -1, pmod: 1, vec2: -1, underbrace: 2, overbrace: 2, op: 1 };
const ACC_ID = /^([A-Za-z]|alpha|beta|gamma|delta|epsilon|eps|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|Theta|Lambda|Sigma|Phi|Psi|Omega)(hat|bar|tilde)$/;
const OP_NAMES = new Set(['Var','Cov','Corr','Expo','Pois','Bern','Bin','Unif','Beta','Geom','NBin','Cauchy','Logistic','Laplace','log','ln','exp','sin','cos','tan','det','P','E']);

function tokenizeMath(s) {
  const toks = []; let i = 0;
  const syms = Object.keys(SYM).filter(k => /^[^A-Za-z0-9]/.test(k)).sort((a, b) => b.length - a.length);
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { let j = i; while (j < s.length && /\s/.test(s[j])) j++; toks.push({ t: 'ws', v: s.slice(i, j) }); i = j; continue; }
    if (c === '\\') { // raw latex command (+ brace groups)
      const lr = s.slice(i).match(/^\\(?:left|right|bigl|bigr|Bigl|Bigr|big|Big)\s*(?:[()\[\]|.]|\\[{}|]|\\[lr](?:vert|Vert|angle|brace|brack|paren|floor|ceil))/);
      if (lr) { toks.push({ t: 'raw', v: lr[0] }); i += lr[0].length; continue; } // \left[ … \right) : delimiters stay as written
      let j = i + 1; if (/[A-Za-z]/.test(s[j] || '')) { while (j < s.length && /[A-Za-z]/.test(s[j])) j++; } else j++;
      while (s[j] === '{') j = readBraceGroup(s, j);
      toks.push({ t: 'raw', v: s.slice(i, j) }); i = j; continue;
    }
    if (c === '"') { let j = s.indexOf('"', i + 1); if (j < 0) j = s.length; toks.push({ t: 'str', v: s.slice(i + 1, j) }); i = j + 1; continue; }
    if (/[A-Za-z]/.test(c)) { let j = i; while (j < s.length && /[A-Za-z]/.test(s[j])) j++; toks.push({ t: 'id', v: s.slice(i, j) }); i = j; continue; }
    if (/[0-9]/.test(c)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j]) && !(s[j] === '.' && s[j + 1] === '.')) j++; toks.push({ t: 'num', v: s.slice(i, j) }); i = j; continue; }
    if ('([{'.includes(c)) { toks.push({ t: 'open', v: c }); i++; continue; }
    if (')]}'.includes(c)) { toks.push({ t: 'close', v: c }); i++; continue; }
    if (c === '_' || c === '^' || c === '/' || c === ',' || c === ';' || c === '&') { toks.push({ t: c === ',' || c === ';' ? 'sep' : c === '&' ? 'amp' : c, v: c }); i++; continue; }
    const sym = syms.find(k => s.startsWith(k, i));
    if (sym) { toks.push({ t: 'sym', v: sym }); i += sym.length; continue; }
    const cp = String.fromCodePoint(s.codePointAt(i));
    toks.push({ t: 'ch', v: cp }); i += cp.length;
  }
  return toks;
}
const UNI_GREEK = {'α':'\\alpha','β':'\\beta','γ':'\\gamma','δ':'\\delta','ε':'\\varepsilon','ζ':'\\zeta','η':'\\eta','θ':'\\theta','κ':'\\kappa','λ':'\\lambda','μ':'\\mu','ν':'\\nu','ξ':'\\xi','π':'\\pi','ρ':'\\rho','σ':'\\sigma','τ':'\\tau','φ':'\\varphi','χ':'\\chi','ψ':'\\psi','ω':'\\omega','Γ':'\\Gamma','Δ':'\\Delta','Θ':'\\Theta','Λ':'\\Lambda','Σ':'\\Sigma','Φ':'\\Phi','Ψ':'\\Psi','Ω':'\\Omega','ℝ':'\\R','ℕ':'\\N','ℤ':'\\Z','ℚ':'\\Q','𝔼':'\\E','ℙ':'\\mathbb{P}'};


// ---- matrices written like Python lists ([[1, 2], [3, 4]]) and dimension notes under a symbol (X::{n x p})
function matchClose(s, i) { const open = s[i], close = { '[': ']', '(': ')', '{': '}' }[open]; let d = 0; for (let k = i; k < s.length; k++) { if (s[k] === open) d++; else if (s[k] === close) { d--; if (!d) return k; } } return -1; }
function splitTop(s, sep) { const out = []; let d = 0, cur = ''; for (const c of s) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; if (c === sep && d === 0) { out.push(cur); cur = ''; } else cur += c; } out.push(cur); return out; }
function matDims(s, nospace) {
  if (!/\[\s*\[|::\s*[{(]/.test(s)) return intervals(s, nospace);
  const tight = (t) => nospace ? t.replace(/\s+/g, '\uE000') : t;
  // dimensions: BASE::{dims}  ->  \underset{\dimn{dims}}{BASE}
  for (let guard = 0; guard < 20; guard++) {
    const m = /::\s*([{(])/.exec(s); if (!m) break;
    const o = m.index + m[0].length - 1; const c = matchClose(s, o); if (c < 0) break;
    const dims = s.slice(o + 1, c).trim();
    let b = m.index; let a = b;
    if (/[\])}]/.test(s[b - 1])) { const cl = s[b - 1], op = { ']': '[', ')': '(', '}': '{' }[cl]; let d = 0; for (a = b - 1; a >= 0; a--) { if (s[a] === cl) d++; else if (s[a] === op) { d--; if (!d) break; } } if (a < 0) a = 0; while (a > 0 && /[A-Za-z0-9_^'\\]/.test(s[a - 1])) a--; }
    else { while (a > 0 && /[A-Za-z0-9_^'\\.{}]/.test(s[a - 1])) a--; }
    const base = s.slice(a, b);
    const dl = dims.split(/\s*(?:\bx\b|×|\bby\b|\*)\s*/).filter(Boolean).map(t => mathToLatex(t)).join('\\times ');
    const bt = !base ? '\\square' : /\[\s*\[/.test(base) ? base : mathToLatex(base);
    s = s.slice(0, a) + tight('\\underset{\\dimn{' + dl + '}}{' + bt + '}') + s.slice(c + 1);
  }
  // matrices
  for (let guard = 0; guard < 20; guard++) {
    const re = /\[\s*\[/g; let m;
    while ((m = re.exec(s))) { const c0 = matchClose(s, m.index); if (!/[A-Za-z0-9}\])]/.test(s[m.index - 1] || '') && c0 > 0 && s.slice(m.index, c0).includes(',')) break; }
    if (!m) break;
    const c = matchClose(s, m.index); if (c < 0) break;
    const inner = s.slice(m.index + 1, c);
    const rows = splitTop(inner, ',').map(r => r.trim()).filter(Boolean).map(r => r.replace(/^\[|\]$/g, ''));
    let tex = '\\begin{bmatrix}' + rows.map(r => splitTop(r, ',').map(e => mathToLatex(e.trim())).join(' & ')).join(' \\\\ ') + '\\end{bmatrix}';
    let rest = s.slice(c + 1); const tp = rest.match(/^(?:\^\s*\{?\s*[tT]\s*\}?(?![A-Za-z])|[tT](?![A-Za-z])|')/); // [[…]]T, [[…]]^T, [[…]]t, [[…]]' = transpose
    if (tp) { tex += '^{\\top}'; rest = rest.slice(tp[0].length); }
    s = s.slice(0, m.index) + tight(tex) + rest;
  }
  return intervals(s, nospace);
}
// intervals: (a,b]  [a,b)  [a,b]  — written with \lparen…\rbrack so mismatched brackets never confuse the parser
function intervals(s, nospace) {
  if (!/[\[(][^\[\]()]*,[^\[\]()]*[\])]/.test(s)) return s;
  const OPEN = { '(': '\\lparen ', '[': '\\lbrack ' }, CLOSE = { ')': '\\rparen', ']': '\\rbrack' };
  const str = s; return s.replace(/(^|[^A-Za-z0-9_\\^'\])}])([\[(])\s*([^,\[\]()\n]{1,40}?)\s*,\s*([^,\[\]()\n]{1,40}?)\s*([\])])/g, (m, pre, o, a, b, c, off) => {
    if (o === '(' && c === ')' && !/(?:\bin|∈|\bon|\bover)\s*$/.test(str.slice(0, off + pre.length))) return m; // (a, b) stays (pair, point, arguments) unless it follows “in”
    const ep = (t) => /^[-+]?\s*(?:[A-Za-z]\w{0,2}|\d+(?:\.\d+)?|\\?infty|infinity|oo|∞|[A-Za-z]_\w+|\d+\/\d+|[A-Za-z]\s*[-+]\s*\w+|[A-Za-z]\(\w+\)|\\[A-Za-z]+(?:_\w+)?)$/.test(t.trim());
    if (!ep(a) || !ep(b)) return m;
    const tex = OPEN[o] + mathToLatex(a.trim()) + ',' + mathToLatex(b.trim()) + CLOSE[c];
    return pre + (nospace ? tex.replace(/\s+/g, '\uE000') : tex);
  });
}
// Real LaTeX (has \commands and none of the natural-language shorthands) is left exactly as written,
// so transcribed notes like s_is_j, xx^T, w^Tw or E(\vec s) are not "helpfully" rewritten.
const NAT_HINT = new RegExp('(^|[^\\\\A-Za-z_^{])(from|to|of|over|sqrt|sum|prod|integral|in|notin|subset|subseteq|union|inter|and|or|if|then|for|where|given|infinity|oo|geq|leq|neq|approx|choose|bar|hat|tilde|RR|NN|ZZ|QQ|CC|PP|EE|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|chi|psi|omega|infty)(?![A-Za-z])|<=|>=|!=|->|=>|<-|\\+-|(^|[^\\\\A-Za-z])E\\s*[\\[|]');
// m_+-m_- is m₊ minus m₋, not m with ±: a + or - right after _ or ^ is the whole script when a letter, a command or a bracket follows the next sign (x^+-1 and e^+-x keep ±)
const PLUS_THEN = /(?<![^\\A-Za-z]e|^e)([_^])([+-])(?=[+-][A-Za-z\\(])/g;
function isPureLatex(src) {
  if (/^\s*\\relax\b/.test(src)) return true;
  if (!/\\[A-Za-z]{2,}|\\[,;:!]/.test(src)) return false;
  const bare = src.replace(/\\(text|mathrm|operatorname\*?|mathbf|mathit|textbf|textit|mbox)\s*\{[^{}]*\}/g, ' ').replace(/\\(?:mathbb|mathbf|mathrm|mathcal|bm)\s+[A-Za-z]/g, ' ').replace(PLUS_THEN, '$1{$2}'); // (\mathbb E[X] is LaTeX, and so is m_+-m_-)
  return !NAT_HINT.test(bare);
}
// In real LaTeX, a simple a/b still becomes a stacked fraction (1/n^2, (1-m)/2, 1/\sqrt N), but only when both
// sides are clean single terms; anything ambiguous (\partial L/\partial w, \right)/..., |x|/|y|, scripts) keeps its slash.
const SL_ARGMAC = '\\\\(?:sqrt|hat|bar|tilde|vec|dot|ddot|mathbf|mathrm|mathcal|mathbb|boldsymbol|operatorname|overline|widehat|widetilde)\\s*(?:\\{[^{}]*\\}|\\\\[A-Za-z]+|[A-Za-z0-9])';
const SL_SCR = '(?:[_^](?:\\{[^{}]*\\}|\\\\[A-Za-z]+|[A-Za-z0-9]))*';
const SL_ATOM = '(?:' + SL_ARGMAC + '|\\\\[A-Za-z]+(?![A-Za-z])|[A-Za-z]|\\d+(?:\\.\\d+)?|\\{[^{}]*\\}|\\([^()]*\\))' + SL_SCR;
const SL_RE = new RegExp('((?:\\d+(?:\\.\\d+)?\\s*)?' + SL_ATOM + ')\\s*/\\s*(' + SL_ATOM + ')', 'g');
function slashFrac(src) {
  const hold = []; let s = src.replace(/\\(?:text|mathrm|operatorname\*?|mbox)\s*\{[^{}]*\}/g, m => { hold.push(m); return '\uE001' + (hold.length - 1) + '\uE002'; });
  for (let guard = 0; guard < 12; guard++) { const t = slashOnce(s); if (t === s) break; s = t; }
  return s.replace(/\uE001(\d+)\uE002/g, (m, i) => hold[+i]);
}
// one a/b → \frac{a}{b}. Each side is one term, which may be a {…} group (even with braces inside: {\Var(\hat{h_t})}/{h_t^2}),
// a command with its arguments, a letter or number, with scripts and (…) / […] after it: f(x)/2, \E[Y^2]/\E[Y]^2, (1-m)/2.
// Kept as a slash: inside an exponent (e^{-n/c}), \partial L/\partial w, 2x/y, |x|/|y|, \right)/…, 1/2x, x/\ln 2, a/b/c.
const SL_OPEN = { ')': '(', ']': '[', '}': '{' }, SL_CLOSE = { '(': ')', '[': ']', '{': '}' };
function slEsc(s, i) { let n = 0; while (i - 1 - n >= 0 && s[i - 1 - n] === '\\') n++; return n % 2 === 1; }
function slBack(s, i) { const c = s[i], o = SL_OPEN[c]; let d = 0; for (let k = i; k >= 0; k--) { if (slEsc(s, k)) continue; if (s[k] === c) d++; else if (s[k] === o && --d === 0) return k; } return -1; }
function slFwd(s, i) { const o = s[i], c = SL_CLOSE[o]; let d = 0; for (let k = i; k < s.length; k++) { if (slEsc(s, k)) continue; if (s[k] === o) d++; else if (s[k] === c && --d === 0) return k; } return -1; }
function slashOnce(s) {
  for (let k = 0; k < s.length; k++) {
    if (s[k] !== '/' || slEsc(s, k)) continue;
    // inside an exponent / subscript: keep the slash (x^{1/2}, e^{-n/c})
    { let inScr = false; const st = []; for (let q = 0; q < k; q++) { if (slEsc(s, q)) continue; if (s[q] === '{') st.push(/[\^_]\s*$/.test(s.slice(Math.max(0, q - 3), q))); else if (s[q] === '}') st.pop(); } inScr = st.some(Boolean); if (inScr) continue; }
    if (/[\^_]\s*$/.test(s.slice(0, k))) continue;
    // numerator: back over scripts and (…)/[…] groups, then the base
    let a = k - 1; while (a >= 0 && s[a] === ' ') a--; if (a < 0) continue;
    const numEnd = a + 1; let ok = true, sawBase = false, call = false;
    for (;;) {
      if (a < 0) break;
      const c = s[a];
      if (c === ')' || c === ']' || (c === '}' && !slEsc(s, a))) {
        const o = slBack(s, a); if (o < 0) { ok = false; break; }
        if (c === '}') { // {…}: a script argument, a command's argument(s), or a bare group (the base)
          if (o > 0 && /[\^_]/.test(s[o - 1])) { a = o - 2; continue; }
          let b = o; while (b > 0 && s[b - 1] === '}') { const o2 = slBack(s, b - 1); if (o2 < 0) break; b = o2; }
          const cm = s.slice(0, b).match(/\\[A-Za-z]+$/); a = (cm ? b - cm[0].length : o) - 1; sawBase = true; break;
        }
        if (o > 0 && /[\^_]/.test(s[o - 1])) { a = o - 2; continue; } // ^(…)
        if (o > 0 && /\\(?:left|right|[bB]igg?[lr]?)$/.test(s.slice(0, o))) { ok = false; break; }
        a = o - 1; call = true;
        if (a < 0 || !/[A-Za-z\]})']/.test(s[a])) { sawBase = true; break; } // (1-m)/2: the bracket itself is the term
        continue;
      }
      if (/[A-Za-z0-9]/.test(c) && a > 0 && /[\^_]/.test(s[a - 1])) { a -= 2; continue; } // x^2, h_t
      if (c === "'") { a--; continue; }
      if (/[A-Za-z]/.test(c)) { const m = s.slice(0, a + 1).match(/\\?[A-Za-z]+$/)[0]; a -= m[0] === '\\' ? m.length : 1; if (m[0] !== '\\' && call && /[A-Za-z]/.test(s[a] || '')) { ok = false; break; } sawBase = true; break; }
      if (/[0-9.]/.test(c)) { while (a >= 0 && /[0-9.]/.test(s[a])) a--; sawBase = true; break; }
      ok = false; break;
    }
    if (!ok || !sawBase) continue;
    { const am = s.slice(0, a + 1).match(/\\(?:sqrt|hat|bar|tilde|vec|dot|ddot|mathbf|mathrm|mathcal|mathbb|boldsymbol|operatorname|overline|widehat|widetilde)\s*$/); if (am) a -= am[0].length; } // \hat\theta/2
    let numStart = a + 1;
    { const pre = s.slice(0, numStart).match(/(\d+(?:\.\d+)?)\s*$/); if (pre && /^\\?[A-Za-z]/.test(s.slice(numStart))) numStart -= pre[0].length; } // 2\pi/3
    const before = s.slice(0, numStart), num = s.slice(numStart, numEnd);
    if (/\\(?:partial|nabla|frac|dfrac|tfrac|sqrt|hat|bar|tilde|vec|dot|ddot|mathbf|mathrm|mathcal|mathbb|boldsymbol|operatorname|overline|d|mathrm\{d\})\s*$/.test(before) && !/^\(/.test(num)) continue; // \partial L/…
    if (/(?:\\left|\\bigl?|\\Bigl?|\\biggl?|\\Biggl?|\\right|\\bigr|\\Bigr)\s*$/.test(before)) continue;
    if (/[A-Za-z0-9)\]}|]\s*$/.test(before) && !/\\[A-Za-z]+\s*$/.test(before)) continue; // 2x/y: which part is on top?
    if (/\/\s*$/.test(before)) continue;
    // denominator: the base, then its arguments, scripts and (…)/[…]
    let b = k + 1; while (s[b] === ' ') b++; const denStart = b; if (b >= s.length) continue;
    let dOk = true, fnLike = false;
    if (s[b] === '{' || s[b] === '(') { const e = slFwd(s, b); if (e < 0) continue; b = e + 1; }
    else if (s[b] === '\\' && /[A-Za-z]/.test(s[b + 1] || '')) { const m = s.slice(b).match(/^\\[A-Za-z]+/)[0]; if (/^\\(?:ln|log|exp|sin|cos|tan|det|max|min|sup|inf|sum|int|prod|lim|left|right)$/.test(m)) continue; b += m.length; fnLike = true; if (s[b] === '[' && m === '\\sqrt') { const e = slFwd(s, b); if (e < 0) continue; b = e + 1; }
      if (s[b] !== '{' && /^\\(?:sqrt|hat|bar|tilde|vec|dot|ddot|mathbf|mathrm|mathcal|mathbb|boldsymbol|operatorname|overline|widehat|widetilde)$/.test(m)) { const g = s.slice(b).match(/^\s*(?:\\[A-Za-z]+|[A-Za-z0-9])/); if (g) b += g[0].length; } // \sqrt N
      while (s[b] === '{') { const e = slFwd(s, b); if (e < 0) { dOk = false; break; } b = e + 1; } }
    else if (/[A-Za-z]/.test(s[b])) { b++; fnLike = true; }
    else if (/[0-9]/.test(s[b])) { while (/[0-9.]/.test(s[b] || '')) b++; }
    else continue;
    if (!dOk) continue;
    for (;;) {
      if (/[\^_]/.test(s[b] || '')) { b++; if (s[b] === '{') { const e = slFwd(s, b); if (e < 0) { dOk = false; break; } b = e + 1; } else if (s[b] === '\\') { const m = s.slice(b).match(/^\\[A-Za-z]+/); b += m ? m[0].length : 1; } else b++; continue; }
      if (s[b] === "'") { b++; continue; }
      if ((s[b] === '(' || s[b] === '[') && fnLike) { const e = slFwd(s, b); if (e < 0) { dOk = false; break; } b = e + 1; continue; }
      break;
    }
    if (!dOk) continue;
    const den = s.slice(denStart, b), after = s.slice(b);
    if (/^[A-Za-z0-9{(]/.test(after) || /^\s*\//.test(after)) continue; // 1/2x, a/b/c
    const strip = (x) => (x[0] === '{' && slFwd(x, 0) === x.length - 1) || (x[0] === '(' && slFwd(x, 0) === x.length - 1) ? x.slice(1, -1) : x;
    return before + '\\frac{' + strip(num) + '}{' + strip(den) + '}' + after;
  }
  return s;
}
// LaTeX that KaTeX / pdflatex would reject but the meaning is clear: empty scripts, a prime right after a superscript, two superscripts in a row
const TEXT_ACC = { '~': 'tilde', '^': 'hat', "'": 'acute', '`': 'grave', '"': 'ddot', '=': 'bar', '.': 'dot' };
function tidyTex(t) {
  t = String(t == null ? '' : t).replace(/[\uE000\uE001]/g, ' ').replace(/\\placeholder\{\}/g, '{}').replace(/([\^_])\{\s*\}/g, '');
  t = t.replace(/\^\{([^{}]*)\}('+)/g, (m, a, q) => '^{' + a + '\\prime'.repeat(q.length) + '}').replace(/\^([A-Za-z0-9])('+)/g, (m, a, q) => '^{' + a + '\\prime'.repeat(q.length) + '}');
  // text-mode accents typed inside math (\~Z, \^x, \"a …) are errors in real LaTeX ("Please use \mathaccent"): use the math accents
  t = t.replace(/(\\+)([~^'`"=.])\s*(\{[^{}]*\}|\\[A-Za-z]+|[A-Za-z0-9])/g, (m, bs, a, arg) => bs.length % 2 ? bs.slice(1) + '\\' + TEXT_ACC[a] + (arg[0] === '{' ? arg : '{' + arg + '}') : m);
  // \big{|}, \Big{(} … (how the equation editor writes sized delimiters) are errors in KaTeX / LaTeX: \big|, \Big(
  t = t.replace(/\\(big|Big|bigg|Bigg)([lrm]?)\s*\{\s*(\\[A-Za-z]+|\\[{}|]|[^{}\s\\])\s*\}/g, (m, s, lr, d) => '\\' + s + lr + d + (/^\\[A-Za-z]/.test(d) ? ' ' : ''));
  for (let g = 0; g < 4; g++) { const u = t.replace(/\^\{([^{}]*)\}\s*\^\{([^{}]*)\}/g, '^{$1$2}').replace(/\^\{([^{}]*)\}\s*\^([A-Za-z0-9])/g, '^{$1$2}').replace(/_\{([^{}]*)\}\s*_\{([^{}]*)\}/g, '_{$1$2}'); if (u === t) break; t = u; }
  return t;
}
function mathToLatex(src) { return tidyTex(mathToLatex0(src)); }
// math found in plain text: remember the words it came from (clicking the formula gives them back). The text around it is unchanged, so line it up.
function wordsOf(raw, parts) {
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i]; if (p.t === 'text') { const k = raw.indexOf(p.v, pos); if (k < 0) return; pos = k + p.v.length; continue; }
    const nx = parts[i + 1]; let end = raw.length;
    if (nx && nx.t === 'text') { const k = raw.indexOf(nx.v, pos); if (k < 0) return; end = k; }
    const w = raw.slice(pos, end).trim(); if (w && w !== p.v && p.t === 'math' && wordsToTex(w) === p.v) p.src = w; pos = end;
  }
}
// ---------------------------------------------------------------- Typst math (the user's choice, Nov 9: formulas are typed in Typst, $bar(X)_n stretch(->)^P mu$)
// A formula typed in Typst is saved with a marker character first, so it is read back as Typst: $ sum_(i=1)^n x_i$.
// The converter (tex2typst) is loaded as globalThis.TypstTex; tests load it from vendor/typst.js.
const TY = '';
const TY_FN = 'cases|mat|vec|sqrt|root|frac|binom|abs|norm|floor|ceil|round|bar|hat|tilde|overline|underline|dot|ddot|macron|breve|check|arrow|cal|bb|bold|italic|upright|sans|frak|mono|op|lr|attach|limits|scripts|stretch|accent|overbrace|underbrace|cancel|display|inline|text|exp|log|ln|sin|cos|tan|det|max|min|sup|inf|lim';
// A formula typed since then is saved with this marker instead: LaTeX and the short forms mixed freely, read by js/formula.js. A formula
// without a marker is LaTeX (typed, pasted, imported, from Claude), or the plain words of a note older than both.
const FX = '\uE0A1';
function fxLib() { return root.Formula || (typeof require === 'function' ? require('./formula.js') : null); }
function fxToTex(src) { return tidyTex(fxLib().toTex(String(src).replace(/^\uE0A1/, '')).tex); }
function tyLib() { const T = (typeof globalThis !== 'undefined' && globalThis.TypstTex) || null; if (!T) throw new Error('Typst converter not loaded'); return T; }
// name(...) calls with balanced parentheses, rewritten by fn
function tyCalls(s, name, fn) {
  let out = '', i = 0; const re = new RegExp('(^|[^A-Za-z.])' + name + '\\(', 'g'); let m;
  while ((m = re.exec(s))) {
    const st = m.index + m[1].length, open = st + name.length; let d = 0, j = open;
    for (; j < s.length; j++) { const c = s[j]; if (c === '"') { j = s.indexOf('"', j + 1); if (j < 0) j = s.length; continue; } if (c === '(') d++; else if (c === ')') { d--; if (!d) break; } }
    if (j >= s.length) break;
    out += s.slice(i, st) + fn(s.slice(open + 1, j)); i = j + 1; re.lastIndex = i;
  }
  return out + s.slice(i);
}
function tySplit(s, sep) { const out = []; let d = 0, q = false, last = 0; for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '"') q = !q; if (q) continue; if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; else if (c === sep && !d) { out.push(s.slice(last, i)); last = i + 1; } } out.push(s.slice(last)); return out; }
function tyPre(s) {
  // forgiving: "cases (…)" / "sqrt (n)" with a space still call the function (real Typst needs them touching)
  s = s.replace(new RegExp('(^|[^A-Za-z.])(' + TY_FN + ')\\s+\\(', 'g'), '$1$2(');
  s = s.replace(/\\\//g, ' slash ');
  // M_X(t), f_n(x), p_theta(x): a one-letter / Greek subscript ends at the bracket (M_{X}(t), not M_{X(t)}) — outside "…"
  s = s.split(/("(?:[^"\\]|\\.)*")/).map((p, k) => k % 2 ? p : p.replace(/_([A-Za-z]|alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega)\(/g, '_$1 (')).join('');
  s = s.replace(/(^|[^A-Za-z."])(grad|gradient)(?![A-Za-z(])/g, '$1nabla'); // user: grad for ∇
  // the notebook's old shortcuts still work: xbar, Xbar, thetahat, mutilde -> bar(x), hat(theta) …
  s = s.replace(/(^|[^A-Za-z."])([A-Za-z]|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|nu|pi|rho|sigma|tau|phi|psi|omega|eta|xi|Sigma|Theta|Lambda)(bar|hat|tilde)(?![A-Za-z(])/g, '$1$3($2)');
  s = tyCalls(s, 'norm', a => ' normopen ' + tyPre(a) + ' normclose ');
  s = tyCalls(s, 'abs', a => 'lr(| ' + tyPre(a) + ' |)');
  s = tyCalls(s, 'attach', a => {
    const parts = tySplit(a, ','); const base = tyPre(parts[0].trim()); const kv = {};
    for (const p of parts.slice(1)) { const m = p.match(/^\s*(t|b|tr|br|tl|bl)\s*:\s*([\s\S]*)$/); if (m) kv[m[1]] = tyPre(m[2].trim()); }
    let r = (kv.t || kv.b) ? 'limits(' + base + ')' : '(' + base + ')';
    if (kv.b) r += '_(' + kv.b + ')'; if (kv.t) r += '^(' + kv.t + ')'; if (kv.br) r += '_(' + kv.br + ')'; if (kv.tr) r += '^(' + kv.tr + ')';
    return r;
  });
  s = tyCalls(s, 'stretch', a => 'limits(' + tyPre(a) + ')');
  return s;
}
// LaTeX typed where Typst is expected ($\nabla \ln q_t$): Typst never writes \name, so that's LaTeX — drawn as LaTeX
function isTexLike(s) { return /\\[A-Za-z]{2,}/.test(String(s || '')); }
function typstToTex(src) {
  if (((String(src).match(/(?<!\\)"/g) || []).length) % 2) throw new Error('unclosed "');
  let t = tyLib().typst2tex(tyPre(String(src == null ? '' : src).replace(/^/, '').trim()), { blockMathMode: false });
  t = t.replace(/\\overset\{((?:[^{}]|\{[^{}]*\})*)\}\{\\(?:rightarrow|to|longrightarrow)\}/g, '\\xrightarrow{$1}')
    .replace(/\\slash\b/g, '/').replace(/\\zws\b/g, '').replace(/(^|[^\\])~/g, '$1\\sim ')
    .replace(/\\tilde(?![{A-Za-z])/g, '\\sim').replace(/\\eq\.triple/g, '\\equiv').replace(/\\normopen\s*/g, '\\|').replace(/\s*\\normclose/g, '\\|')
    .replace(/(^|[\s&])\\text\{([a-z][^{}]*)\}(?=\s)/g, '$1\\text{ $2 }').replace(/\n/g, ' ').trim();
  const bad = t.match(/\\[A-Za-z]+\.[A-Za-z.]+/); if (bad) throw new Error('unknown symbol ' + bad[0].slice(1));
  return t;
}
// a formula that won't read as Typst yet: shown in red as you typed it (the Typst stays saved, so you can fix it)
function tyErrTex(src) {
  const m = { '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '_': '\\_', '^': '\\textasciicircum{}', '&': '\\&', '#': '\\#', '%': '\\%', '$': '\\$', '~': '\\textasciitilde{}' };
  return '\\textcolor{#B4462D}{\\texttt{' + String(src).replace(/^/, '').trim().replace(/[\\{}_^&#%$~]/g, c => m[c]) + '}}';
}
// LaTeX -> Typst, for opening a formula that was written another way. macros: the notebook's \E, \R …
function texToTypst(tex, macros) {
  let t = String(tex || '').replace(/\\xrightarrow\{((?:[^{}]|\{[^{}]*\})*)\}/g, '\\overset{$1}{\\rightarrow}').replace(/\\operatorname\*\{([^{}]*)\}/g, '\\operatorname{$1}');
  let y = tyLib().tex2typst(t, { customTexMacros: macros || {}, fracToSlash: true, preferShorthands: true });
  y = y.replace(/\bnabla\b/g, 'grad').replace(/\bmacron\(/g, 'bar(').replace(/\b([A-Z])\1\b(?!\()/g, (m, L) => 'RNZQC'.includes(L) ? m : 'bb(' + L + ')')
    .replace(/\blimits\(([^()]*)\)\^/g, (m, b) => /->|arrow/.test(b) ? 'stretch(' + b + ')^' : m).replace(/\s*\\\/\s*/g, ' \\/ ').replace(/\s{2,}/g, ' ').trim();
  return y;
}
// what you type in words mode: real LaTeX stays as written, anything else goes through the word shortcuts first
function wordsToTex(src) {
  const l = String(src == null ? '' : src).trim();
  if (l.startsWith(FX)) return fxToTex(l);
  if (l.startsWith(TY)) { if (isTexLike(l.slice(1))) return mathToLatex(l.slice(1).trim()); try { return typstToTex(l); } catch (e) { return tyErrTex(l); } }
  if (/\\[a-zA-Z]/.test(l) && !/[a-z]{4,}\s[a-z]{3,}/.test(l.replace(/\\(?:text|mathrm|operatorname\*?|mathbf|mathit|textbf|textit|mbox)\s*\{[^{}]*\}/g, ' ').replace(/\\[a-zA-Z]+/g, ''))) return mathToLatex(l);
  return mathToLatex(rewritePhrases(l));
}
// _ and ^ take everything up to the next space as the script (the user's rule): x_i+1, a_n-1, x_ij, e^tX, e^-x, lim_n->infty.
// A comma, ; : = < > | ' ! or a closing bracket also ends it. For _ an opening bracket ends it (p_theta(x), f_X(x)); ^ only goes into one for
// e^…: e to a function (e^R(X_0)). "/" stays in ^ after 1 or letters (x^1/2, (2pi)^n/2) but t^2/2 is t²/2. Another _ or ^ in the run: the one-token rule.
function scriptRuns(src) {
  src = src.replace(PLUS_THEN, '$1{$2}').replace(/([_^])([+-])(?=[<=,;:)\]}|]|(?<=\+)>)/g, '$1{$2}'); // m_-<4, q^+=p, q^+>0: only the sign is the script
  let out = '', i = 0;
  while (i < src.length) {
    const c = src[i];
    if ((c !== '_' && c !== '^') || (i > 0 && src[i - 1] === '\\')) { out += c; i++; continue; }
    const n0 = src[i + 1];
    if (n0 == null || /[\s{(\[_^*\uE000'"]/.test(n0)) { out += c; i++; continue; }
    const eBase = /(^|[^\\A-Za-z])e$/.test(out), big = c === '_' && /(?:^|[^A-Za-z])\\?(?:sum|prod|int|integral|lim|limsup|liminf|bigcup|bigcap|cup|cap|union|max|min|sup|inf|argmax|argmin)$/.test(out); // sum_i=1^n
    let j = i + 1, d = 0, nested = false;
    while (j < src.length) {
      const ch = src[j], run = src.slice(i + 1, j);
      if (d > 0) { if ('([{'.includes(ch)) d++; else if (')]}'.includes(ch)) d--; j++; continue; }
      if (/[A-Za-z0-9\u0370-\u03ff∞]/.test(ch)) { j++; continue; }
      if (ch === '\\') { j++; while (j < src.length && /[A-Za-z]/.test(src[j])) j++; continue; }
      if (ch === '-' && src[j + 1] === '>') { if (c === '_' && run) { j += 2; continue; } break; } // lim_n->infty
      if (ch === '+' || ch === '-' || (ch === '*' && c === '_')) { j++; continue; }
      if (ch === '.' && /\d$/.test(run) && /\d/.test(src[j + 1] || '')) { j++; continue; }
      if (ch === '/' && c === '^' && (eBase || /^-?(?:1|[A-Za-z]+)$/.test(run))) { j++; continue; }
      if ((ch === '^' || ch === '_') && c === '^' && eBase && run) { j++; continue; } // e^-x^2/2 is e^{-x^2/2}
      if (ch === '(' && c === '^' && eBase && run) { d = 1; j++; continue; } // e^R(X_0), e^r(x_0): e to a function
      if (big && /[=<>≤≥∈]/.test(ch)) { j++; continue; }
      if (ch === '_' || (ch === '^' && c === '^')) nested = true; // x_ij^2: a ^ just ends the subscript; e^…^…: the one-token rule
      break;
    }
    let run = src.slice(i + 1, j);
    while (/[+\-]$/.test(run) && run.length > 1 && !/->$/.test(run)) { run = run.slice(0, -1); j--; }
    if (nested || run.length <= 1 || d > 0) { out += c; i++; continue; }
    out += c + '{' + run + '}'; i = j;
  }
  return out;
}
// in an exponent a fraction is written with a slash: e^{-x^2/2}, (…)^{1/r}, e^{-n/c}
function braceEnd(t, i) { let d = 0; for (let k = i; k < t.length; k++) { if (t[k] === '\\') { k++; continue; } if (t[k] === '{') d++; else if (t[k] === '}' && --d === 0) return k; } return -1; }
function topSign(x) { let d = 0; for (let k = 0; k < x.length; k++) { const ch = x[k]; if (ch === '\\') { k++; continue; } if ('{(['.includes(ch)) d++; else if ('})]'.includes(ch)) d--; else if (d === 0 && k > 0 && (ch === '+' || ch === '-')) return true; } return false; }
function fracToSlash(s) {
  let out = '', i = 0;
  while (i < s.length) {
    if (s.startsWith('\\frac{', i)) {
      const a1 = braceEnd(s, i + 5), b1 = a1 > 0 && s[a1 + 1] === '{' ? braceEnd(s, a1 + 1) : -1;
      if (b1 > 0) {
        const A = fracToSlash(s.slice(i + 6, a1)), B = fracToSlash(s.slice(a1 + 2, b1));
        const simpleB = /^(?:\d+(?:\.\d+)?|[A-Za-z]|\\[A-Za-z]+)(?:[_^](?:\{[^{}]*\}|[A-Za-z0-9]))*$/.test(B);
        out += (topSign(A) ? '(' + A + ')' : A) + '/' + (simpleB ? B : '(' + B + ')'); i = b1 + 1; continue;
      }
    }
    out += s[i++];
  }
  return out;
}
function supSlash(t) {
  let out = '', i = 0;
  while (i < t.length) {
    if (t[i] === '\\') { const m = t.slice(i).match(/^\\(?:[A-Za-z]+|.)/); out += m[0]; i += m[0].length; continue; }
    if (t[i] === '^' && t[i + 1] === '{') { const e = braceEnd(t, i + 1); if (e > 0) { out += '^{' + fracToSlash(supSlash(t.slice(i + 2, e))) + '}'; i = e + 1; continue; } }
    out += t[i++];
  }
  return out;
}
function mathToLatex0(src) {
  src = String(src == null ? '' : src).replace(/\uE000/g, ' ');
  src = src.replace(/(^|[^A-Za-z\\])(?:normal|Normal|gaussian|Gaussian)\s?\(/g, '$1N('); // X ~ normal(0, 1) -> N(0, 1) // internal spacer from natural-math matrices, never part of the LaTeX
  src = src.replace(/(^|[\s=(])(\d+)\/([A-Za-z][A-Za-z0-9]*(?:[-+][A-Za-z0-9]+)+)(?=$|[\s,;=)])/g, '$1{$2}/{$3}'); // 1/ad-bc: the denominator runs to the space
  if (isPureLatex(String(src == null ? '' : src))) return slashFrac(String(src).trim()).replace(/([_^])(\d{2,})(?!\d)/g, '$1{$2}').replace(/([_^])-(\d+|[A-Za-z])(?![A-Za-z0-9])/g, '$1{-$2}').replace(/\\el(?![A-Za-z])/g, '\\ell'); // V_11 means V_{11}, A^-1 means A^{-1} even in real LaTeX
  src = scriptRuns(src).replace(/\\el(?![A-Za-z])/g, '\\ell');
  src = src.replace(/(^|[^<>!=:])=\^(?:\{([^{}]+)\}|([A-Za-z]))/g, (m, a, b, c) => a + '\\overset{' + (b || c) + '}{=}'); // X =^d Y
  src = matDims(String(src == null ? '' : src).replace(/\uE000/g, ' '));
  const toks = tokenizeMath(src); let p = 0, scr = 0;
  const latexish = /\\[A-Za-z]{2,}/.test(src);
  // one bar inside P(…), E[…], f_{…} means "given" (P(A|B), f_{X|Y}); two bars are an absolute value
  for (let k = 0; k < toks.length; k++) {
    if (toks[k].t !== 'open') continue;
    let d = 0, end = -1; const bars = [];
    for (let q = k + 1; q < toks.length; q++) { const x = toks[q]; if (x.t === 'open') d++; else if (x.t === 'close') { if (d === 0) { end = q; break; } d--; } else if (d === 0 && ((x.t === 'ch' && x.v === '|') || (x.t === 'sym' && /\|/.test(x.v)))) bars.push(x.v === '|' ? q : -1); }
    if (end > 0 && bars.length === 1 && bars[0] > k + 1 && bars[0] < end - 1) toks[bars[0]] = { t: 'sym', v: '∣' };
  }
  const peek = (k = 0) => toks[p + k];
  const skipWs = () => { while (peek() && peek().t === 'ws') p++; };
  const CLOSE = { '(': ')', '[': ']', '{': '}' };
  function parseSeq(stopAt) { // returns array of items {tex, group?:inner}
    const items = [];
    while (p < toks.length) {
      const t = peek();
      if (t.t === 'close' && stopAt && (t.v === stopAt || stopAt === 'ARG' || (stopAt === 'BR' && t.v !== '}'))) break;
      if (t.t === 'close') { p++; items.push({ tex: t.v === '}' ? '\\}' : t.v }); continue; }
      if (stopAt === 'ARG' && t.t === 'sep') break;
      if (t.t === 'ws') { p++; items.push({ ws: true }); continue; }
      if (t.t === 'id' && /^(hat|bar|tilde)$/.test(t.v) && !(toks[p + 1] && toks[p + 1].t === 'open' && toks[p + 1].v === '(')) {
        let k = items.length - 1; while (k >= 0 && items[k].ws) k--;
        if (k >= 0 && !items[k].frac) { p++; const prev = items[k]; items.splice(k); items.push({ tex: '\\' + t.v + '{' + strip(prev) + '}' }); continue; }
      }
      if (t.t === '/' && latexish) { p++; items.push({ tex: '/' }); continue; } // real LaTeX: a slash is a slash
      if (t.t === '/') {
        p++; skipWs();
        let num = items.pop(); while (num && num.ws) num = items.pop();
        const den = parsePostfix();
        if (!num) { items.push({ tex: '/' }); if (den) items.push(den); continue; }
        items.push({ tex: '\\frac{' + strip(num) + '}{' + strip(den || { tex: '' }) + '}', frac: true });
        continue;
      }
      const it = parsePostfix(); if (it) items.push(it);
    }
    return items;
  }
  function strip(it) { return it.group != null && !it.post ? it.group : it.tex; }
  function join(items) {
    let out = '', sawWs = false;
    for (const it of items) {
      if (it.ws) { sawWs = true; continue; }
      const s = it.tex;
      if (out && (sawWs || /\\int/.test(out)) && /^d[A-Za-z]$/.test(s) && /[A-Za-z0-9)\]}]$/.test(out)) out += '\\,';
      else if (out && /\\[A-Za-z]+$/.test(out) && /^[A-Za-z0-9]/.test(s)) out += ' ';
      else if (out && sawWs && /[A-Za-z0-9]$/.test(out) && /^[A-Za-z0-9]/.test(s)) out += ' ';
      out += s; sawWs = false;
    }
    return out;
  }
  function parseArgs() { // after '(' consumed: comma-separated
    const args = [];
    for (;;) {
      const its = parseSeq('ARG'); args.push(join(its));
      const t = peek(); if (!t) break;
      if (t.t === 'sep') { p++; continue; }
      if (t.t === 'close') { p++; break; }
    }
    return args;
  }
  function parseScriptAtom() {
    skipWs();
    const t = peek(); if (!t) return '';
    if (t.t === 'sym' && t.v === '*') { p++; return '*'; }
    if (t.v === '-') { p++; const n = peek(); if (!n || ['close', 'sep', 'ws', '_', '^', '/'].includes(n.t)) return '-'; const a = parseAtom(); return '-' + (a ? strip(a) : ''); } // x^- (left limit) keeps the following ")"
    if (t.v === '+') { const n = toks[p + 1]; if (!n || ['close', 'sep', 'ws', '_', '^', '/'].includes(n.t)) { p++; return '+'; } }
    if (latexish && t.t === 'id' && /^[a-z]{2,3}$/.test(t.v) && WORDS[t.v] === undefined && !GREEK_NAMES.has(t.v)) { toks.splice(p + 1, 0, { t: 'id', v: t.v.slice(1) }); toks[p] = { t: 'id', v: t.v[0] }; }
    const a = parseAtom(true); return a ? strip(a) : '';
  }
  function parsePostfix() {
    const t0 = peek();
    let a = parseAtom(); if (!a) return null;
    const canApply = t0 && (t0.t === 'id' || t0.t === 'raw') && !/^\\text/.test(a.tex);
    let hasSub = false, hasSup = !!a.sup;
    for (;;) {
      const t = peek();
      if (t && (t.t === '_' || t.t === '^')) {
        p++; const sc = parseScriptAtom();
        if (t.t === '^' && hasSup && a.sup) { a = { tex: '(' + a.tex + ')', post: a.post || ' ' }; hasSub = hasSup = false; } // exp(x)^2 -> (e^{x})^{2}
        if ((t.t === '_' && hasSub) || (t.t === '^' && hasSup)) { a = { tex: '{' + a.tex + '}', post: a.post || ' ', group: a.group }; hasSub = hasSup = false; }
        if (t.t === '_') hasSub = true; else hasSup = true;
        a = { tex: a.tex + t.t + '{' + sc + '}', post: (a.post || '') + t.t + '{' + sc + '}', group: a.group };
        continue;
      }
      if (t && t.t === 'open' && t.v !== '{' && canApply) { const g = parseAtom(); a = { tex: a.tex + g.tex, post: (a.post || '') + g.tex }; hasSub = hasSup = false; continue; }
      if (t && t.t === 'sym' && t.v === "'") { p++; if (hasSup) { a = { tex: '{' + a.tex + '}', post: a.post || ' ', group: a.group }; hasSub = hasSup = false; } a = { tex: a.tex + "'", group: a.group, post: (a.post || '') + "'" }; continue; }
      if (t && t.t === 'sym' && t.v === '*') { const n2 = toks[p + 1]; if (!n2 || ['ws', 'close', 'sep', '_', '^', '/'].includes(n2.t) || n2.t === 'sym') { p++; if (hasSup) { a = { tex: '{' + a.tex + '}', post: a.post || ' ', group: a.group }; hasSub = false; } hasSup = true; a = { tex: a.tex + '^{*}', group: a.group, post: (a.post || '') + '^{*}' }; continue; } }
      if (t && t.t === 'ch' && t.v === '!') { p++; a = { tex: a.tex + '!', group: a.group, post: (a.post || '') + '!' }; continue; }
      break;
    }
    return a;
  }
  function parseAtom(inScript) {
    const t = peek(); if (!t) return null;
    if (t.t === 'open') {
      if (t.v === '{' && toks[p + 1] && toks[p + 1].t === 'sym' && toks[p + 1].v === '*' && toks[p + 2] && toks[p + 2].v === '}') { p += 3; return { tex: '{*}', group: '*' }; } // ^{*} stays a star
      p++; if (inScript) scr++; const inner = join(parseSeq(t.v === '{' ? '}' : 'BR')); if (inScript) scr--; let R = t.v === '{' ? '\\}' : CLOSE[t.v];
      if (peek() && peek().t === 'close') { if (t.v !== '{') R = peek().v; p++; }
      const big = /\\frac|\\sum|\\int|\\prod/.test(inner) && !/\\(right|[bB]igg?r?)$/.test(inner); // "\left( ... \right)" already sized
      const L = t.v === '{' ? '\\{' : t.v;
      const tex = big ? '\\left' + (L === '\\{' ? '\\{' : L) + inner + '\\right' + (R === '\\}' ? '\\}' : R) : L + inner + R;
      return { tex, group: inner };
    }
    p++;
    if (t.t === 'num') return { tex: t.v };
    if (t.t === 'str') { const v = t.v.replace(/([%&#$_{}])/g, '\\$1'); return { tex: '\\text{' + (/^[A-Za-z]/.test(v) && p > 1 ? ' ' : '') + v + (/[A-Za-z]$/.test(v) && p < toks.length ? ' ' : '') + '}' }; }
    if (t.t === 'raw') return { tex: t.v };
    if (t.t === 'sym') {
      const AR = { '->': 'xrightarrow', '→': 'xrightarrow', '<-': 'xleftarrow', '=>': 'xRightarrow', '⇒': 'xRightarrow', '<=>': 'xLeftrightarrow', '-->': 'xrightarrow' };
      if (AR[t.v] && peek() && (peek().t === '^' || peek().t === '_')) {
        let up = '', dn = '';
        for (let g = 0; g < 2; g++) {
          const n = peek(); if (!n || (n.t !== '^' && n.t !== '_')) break;
          p++; let lab;
          const o = peek();
          if (o && o.t === 'open') { p++; const startP = p; let d = 1; let raw = ''; while (p < toks.length) { const x = toks[p]; if (x.t === 'open') d++; if (x.t === 'close') { d--; if (d === 0) { p++; break; } } raw += x.v; p++; } lab = /^[A-Za-z. ]+$/.test(raw) && /[a-z]{2}|\./.test(raw) ? '\\text{' + raw.trim() + '}' : mathToLatex(raw); }
          else lab = parseScriptAtom();
          if (n.t === '^') up = lab; else dn = lab;
        }
        return { tex: '\\' + AR[t.v] + (dn ? '[' + dn + ']' : '') + '{' + up + '}' };
      }
      return { tex: SYM[t.v] || t.v };
    }
    if (t.t === 'ch') return { tex: UNI_GREEK[t.v] || SYM[t.v] || (t.v === '|' ? '|' : t.v) };
    if (t.t === 'sep') return { tex: t.v };
    if (t.t === 'amp') return { tex: '&' };
    if (t.t === 'id') {
      const w = t.v; const nx = peek();
      const call = nx && nx.t === 'open' && nx.v === '(';
      if (call && w === 'exp') { p++; const a = parseArgs(); return { tex: 'e^{' + a.join(',') + '}', sup: true }; } // exp(x) -> e^{x}
      if (call && FUNCS[w] !== undefined) {
        p++; const a = parseArgs();
        switch (w) {
          case 'sqrt': return { tex: '\\sqrt{' + a[0] + '}' };
          case 'root': return { tex: '\\sqrt[' + a[0] + ']{' + (a[1] || '') + '}' };
          case 'frac': return { tex: '\\frac{' + a[0] + '}{' + (a[1] || '') + '}' };
          case 'binom': return { tex: '\\binom{' + a[0] + '}{' + (a[1] || '') + '}' };
          case 'abs': return { tex: '\\left|' + a[0] + '\\right|' };
          case 'norm': return { tex: '\\left\\|' + a[0] + '\\right\\|' };
          case 'floor': return { tex: '\\lfloor ' + a[0] + '\\rfloor' };
          case 'ceil': return { tex: '\\lceil ' + a[0] + '\\rceil' };
          case 'cal': return { tex: '\\mathcal{' + a[0] + '}' };
          case 'bb': return { tex: '\\mathbb{' + a[0] + '}' };
          case 'bold': return { tex: '\\mathbf{' + a[0] + '}' };
          case 'upright': case 'op': return { tex: '\\mathrm{' + a[0] + '}' };
          case 'text': return { tex: '\\text{' + a[0] + '}' };
          case 'ind': case 'indicator': return { tex: 'I(' + a[0] + ')' };
          case 'underbrace': case 'overbrace': return { tex: '\\' + w + '{' + a[0] + '}' + (w === 'underbrace' ? '_' : '^') + '{' + (a[1] || '') + '}' };
          case 'cases': return { tex: '\\begin{cases}' + a.join(' \\\\ ') + '\\end{cases}' };
          default: return { tex: '\\' + w + '{' + a[0] + '}' };
        }
      }
      if (w === 'E') { let q = p; while (toks[q] && toks[q].t === 'ws') q++; const n2 = toks[q]; if (n2 && (n2.v === '[' || n2.v === '|' || (q === p && n2.v === '(' && !latexish))) return { tex: '\\E' }; }
      if (/^([A-Z])\1$/.test(w) && nx && (nx.v === "'" || nx.v === '′')) return { tex: w }; // CC' is C times C-transpose, not ℂ'
      if (/^(cup|union|cap|inter|intersection)$/.test(w) && nx && nx.t === '_') return { tex: /^(cup|union)$/.test(w) ? '\\bigcup' : '\\bigcap' }; // cup_{n=1}^oo A_n
      if (WORDS[w] !== undefined) return { tex: WORDS[w] };
      if ((inScript || scr) && /[a-z]/.test(w) && /[A-Z]/.test(w) && w.length <= 4) return { tex: w }; // e^tX: letters, not a word
      if (/^[A-Z]{3,}$/.test(w) && !ACRONYMS.has(w)) return { tex: w }; // BVB', BAA'B': products of matrices, not a word
      { const am = w.match(ACC_ID); if (am && !ACCENT_STOP.test(w)) return { tex: '\\' + am[2] + '{' + (am[1].length === 1 ? am[1] : (WORDS[am[1]] || am[1])) + '}' }; }
      if (w.length === 1) return { tex: w };
      if (/^[A-Za-z]{2}$/.test(w) && (!(inScript || scr) || /^[a-z]{2}$/.test(w))) return { tex: w }; // e.g. dx, xy, x_ij
      if (/^d[A-Za-z]{1,3}$/.test(w)) return { tex: w }; // dga, dtheta-ish differentials
      return { tex: '\\mathrm{' + w + '}' };
    }
    return { tex: t.v };
  }
  const out = join(parseSeq(null));
  return supSlash(out).replace(/^\\;(?=\\(?:forall|exists))/, '');
}

// ---------------------------------------------------------------- natural-language math (no $ needed)
const GREEK_NAMES = new Set(['alpha','beta','gamma','delta','epsilon','eps','varepsilon','zeta','eta','theta','iota','kappa','lambda','mu','nu','xi','pi','rho','sigma','tau','upsilon','phi','varphi','chi','psi','omega','Gamma','Delta','Theta','Lambda','Xi','Pi','Sigma','Phi','Psi','Omega']);
const ACRONYMS = new Set(['MVN','SVD','MLE','MAP','PDF','PMF','CDF','MGF','IID','CLT','LLN','SLLN','WLLN','MSE','OLS','GLS','ANOVA','MCMC','EM','KL','TV','LHS','RHS','DNA','CEO','USA','RMS','SNR','MAX','MIN','IFF','QED','LCM','GCD','PCA','ICA','RBM'].filter(x => x.length >= 3));
const MATH_WORDS = new Set(['infty','cong','equiv','geq','leq','neq','ge','le','ne','gt','lt','infinity','oo','indep','emptyset','nothing','approx','sim','propto','cdot','ldots','cdots','dots','partial','nabla','sqrt','binom','RR','NN','ZZ','QQ','EE','PP','notin','subseteq','supseteq','bigunion','biginter','qed','setminus','subset','supset']);
const FUNC_WORDS = new Set(['P','E','f','g','h','F','G','H','Var','Cov','Corr','sqrt','abs','norm','hat','bar','tilde','vec','binom','max','min','sup','inf','log','ln','exp','sin','cos','tan','lim','sum','prod','integral','floor','ceil','Gamma','Beta','Pois','Expo','Bin','Bern','Unif','Geom','NBin','N','Cauchy','Logistic','Laplace','MGF','M','phi','psi','I','frac','cal','bb','SD','Pr','det','tr','rank','dim','cases','mat','pmod']);
const SENT_ARTICLES = new Set(['a', 'A', 'I']);
const ACC_BASE = '[A-Za-z]|alpha|beta|gamma|delta|epsilon|eps|zeta|eta|theta|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|Theta|Lambda|Sigma|Phi|Psi|Omega';
const ACCENT_STOP = /^(what|that|chat|ghat|khat|shat)$/i; // English words that look like letter+hat
const STRONG_RE = /[=<>^_~|∣+∑∏∫→←⇒⇔↦≤≥≠≈∼∈∉⊂⊆⊇∪∩∅∀∃∂∇√±∓×·⊥⫫∞∝≡λμσθαβγδεπρτφχψωΓΔΘΛΣΦΨΩℝℕℤℚ𝔼ℙ]|->|\\[A-Za-z]/u;
function tokCore(t) {
  t = t.replace(/([A-Za-z0-9)\]]!+)?[.,;:!?]*$/, (m, f) => f ? f : '');
  for (let g = 0; g < 4; g++) {
    let d = 0; for (const c of t) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; }
    if (d > 0 && /^[(\[{]/.test(t)) t = t.slice(1); else if (d < 0 && /[)\]}]$/.test(t)) t = t.slice(0, -1); else break;
  }
  return t;
}
function balanced(t) { let d = 0; for (const c of t) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; } return d === 0; }
function isStrongTok(t) {
  if (!t) return false;
  if (/^[-−/*]$/.test(t)) return true;
  { const mm = t.match(/^[-+−]([A-Za-z]+)$/); if (mm && (MATH_WORDS.has(mm[1]) || GREEK_NAMES.has(mm[1]))) return true; }
  if (/^[*·][A-Za-z(|\[]/.test(t)) return true;
  if (/^([A-Za-z]|\d+)!$/.test(t) || /\)!$/.test(t)) return true;
  if (STRONG_RE.test(t)) return true;
  if (MATH_WORDS.has(t) || GREEK_NAMES.has(t)) return true;
  if (/^[A-Za-z]{1,7}[(\[]/.test(t)) { const w = t.match(/^[A-Za-z]+/)[0]; if (w.length === 1 || FUNC_WORDS.has(w) || GREEK_NAMES.has(w)) return true; }
  if (/^[A-Za-z0-9().^_{}]{1,10}\/[A-Za-z0-9().^_{}]{1,10}$/.test(t) && !/^(and\/or|either\/or|he\/she|his\/her|him\/her|s\/he|yes\/no|true\/false|on\/off|input\/output|w\/o|b\/c|b\/w|c\/o|w\/r|n\/a|km\/h|read\/write|50\/50|24\/7)$/i.test(t) && !/^(I\/O|A\/B|W\/L|P\/E)$/.test(t) && !(/^[A-Za-z]{4,}\/[A-Za-z]{4,}$/.test(t)) && !/^[A-Z][a-z]{2,}\/[A-Z][a-z]{2,}$/.test(t)) return true;
  if (/^[A-Za-z0-9!]{1,4}\/\(/.test(t) || /\)\/[A-Za-z0-9(]/.test(t)) return true; // n!/(k!(n-k)!), (a+b)/n
  if (/^[A-Za-z0-9]{1,2}[-*][A-Za-z0-9]{0,2}$/.test(t) && /[*]|^[A-Za-z0-9]{1,2}-[A-Za-z0-9]{1,2}$/.test(t) && !/-(th|st|nd|rd)$/i.test(t)) return true;
  if (/^[A-Za-z]'+[(\[]/.test(t)) return true; // f'(x)
  if (/(?:^|[-+*\/=(])(?:exp|log|ln|sqrt|sin|cos|tan|P|E|Var)\(/.test(t) && /^[-+]?[\dA-Za-z(]/.test(t) && /[-+*\/=]/.test(t)) return true; // 1-exp(-n/c)
  if (/^\d+\/[A-Za-z][A-Za-z0-9]*(?:[-+][A-Za-z0-9]+)+$/.test(t)) return true; // 1/ad-bc
  if (/^\d+[A-Za-z]$/.test(t) || /^[A-Za-z]\d+$/.test(t)) return true; // 2x, x2
  if (/^[A-Za-z]'+$/.test(t)) return true; // f'
  return false;
}
function isVarTok(t) { return /^[A-Za-z]$/.test(t) && !SENT_ARTICLES.has(t); }
function isNumTok(t) { return /^-?\d+(\.\d+)?$/.test(t); }
function isMathy(t) { const c = tokCore(t); return isStrongTok(c) || isVarTok(c) || isNumTok(c) || c === 'A' || c === 'I'; }

const REL_PHRASES = [
  ['is greater than or equal to', '≥'], ['greater than or equal to', '≥'], ['greater than or equal', '≥'], ['is at least', '≥'],
  ['is less than or equal to', '≤'], ['less than or equal to', '≤'], ['less than or equal', '≤'], ['is at most', '≤'],
  ['is strictly greater than', '>'], ['is greater than', '>'], ['greater than', '>'], ['is strictly less than', '<'], ['is less than', '<'], ['less than', '<'],
  ['is not equal to', '≠'], ['not equal to', '≠'], ['does not equal', '≠'], ['is equal to', '='], ['equals', '='],
  ['is approximately equal to', '≈'], ['is approximately', '≈'], ['approximately equal to', '≈'], ['approximately', '≈'],
  ['is proportional to', '∝'], ['proportional to', '∝'],
  ['converges in distribution to', '\\xrightarrow{d}'], ['converges in probability to', '\\xrightarrow{P}'], ['converges almost surely to', '\\xrightarrow{a.s.}'], ['converges a.s. to', '\\xrightarrow{a.s.}'],
  ['converges to', '→'], ['goes to', '→'], ['tends to', '→'], ['approaches', '→'],
  ['is distributed as', '∼'], ['distributed as', '∼'], ['has the same distribution as', '\\eqd'], ['equals in distribution', '\\eqd'],
  ['is independent of', '⫫'], ['independent of', '⫫'],
  ['is an element of', '∈'], ['is not in', '∉'], ['not in', '∉'], ['element of', '∈'], ['belongs to', '∈'], ['is in', '∈'],
  ['is a subset of', '⊆'], ['subset of', '⊆'], ['is contained in', '⊆'],
  ['plus or minus', '±'], ['plus', '+'], ['minus', '-'], ['times', '×'], ['divided by', '/'], ['over', '/'],
  ['given', '∣'], ['is congruent to', '≡'], ['congruent to', '≡'], ['cong', '≡'], ['mod', '\\bmod'], ['implies', '\\implies'], ['if and only if', '⇔'], ['iff', '⇔'], ['is defined as', ':='], ['defined as', ':='],
  ['union', '∪'], ['intersect', '∩'], ['inter', '∩'], ['intersection', '∩'], ['cap', '∩'], ['cup', '∪'], ['in', '∈']
];
const BIG_OPS = { sum: 'sum', summation: 'sum', product: 'prod', prod: 'prod', union: 'bigunion', intersection: 'biginter', integral: 'integral', int: 'integral' };
function rewritePhrases(s) {
  s = matDims(s, true);
  s = s.replace(/\bchi[- ]?squared?(?![A-Za-z])(?:\s*_\s*(?:\(([^()]+)\)|([A-Za-z0-9]+))|\s+with\s+([A-Za-z0-9]+)\s+(?:df|degrees of freedom))?/gi, (m, p, a, b) => 'chi^2' + ((p || a || b) ? '_(' + (p || a || b) + ')' : ''));
  s = s.replace(/(\S)[ \t]+([_^])(?=[\w({-])/g, '$1$2');
  // the words user types for symbols (Equation Lab): Prob( and prob of -> P(, e[ -> E[, var( -> Var(, el -> ℓ, infty / oo -> ∞,
  // script F -> 𝓕, arg max -> argmax, tilda -> tilde, (mod n), <x, y>, "from - infty", inf_a^b (with both limits it is an integral)
  s = s.replace(/\b[Pp]rob\s*\(/g, 'P(').replace(/(^|[^A-Za-z\\])e\[/g, '$1E[').replace(/\bvar\s*\(/g, 'Var(').replace(/\\el(?![A-Za-z])/g, '\\ell');
  s = s.replace(/(^|[^\\A-Za-z])infty(?![A-Za-z])/g, '$1∞').replace(/\btilda\b/g, 'tilde').replace(/\barg\s*(max|min)(?![A-Za-z])/gi, (m, w) => 'arg' + w.toLowerCase());
  s = s.replace(/\b(?:script|curly|calligraphic|mathcal|cal)\s+([A-Z])(?![A-Za-z0-9])/g, 'cal($1)');
  s = s.replace(/\b(from|to)\s+([-−])\s+(?=[A-Za-z0-9∞])/g, '$1 -');
  s = s.replace(/\binf(?=_(?:\{[^{}]*\}|\([^()]*\)|[^\s^{(]+)\^)/g, 'int');
  s = s.replace(/\(\s*mod\s+([^()\s]+)\s*\)/g, 'pmod($1)');
  s = s.replace(/(^|[\s(=,])<\s*([A-Za-z0-9_^]+)\s*,\s*([A-Za-z0-9_^]+)\s*>(?![A-Za-z0-9(])/g, '$1⟨$2,$3⟩');
  // "f(x) = case 1 if x >= 0 case 0 otherwise": a piecewise function (each "case" is a value, then its condition)
  { const m = s.match(/(=|:=)\s*cases?\s+/);
    if (m && (s.slice(m.index).match(/\bcases?\s+/g) || []).length >= 2) {
      const st = m.index + m[1].length; const rest = s.slice(st); let end = rest.search(/[;\n]|\.(?:\s|$)/); if (end < 0) end = rest.length;
      const rows = rest.slice(0, end).split(/\bcases?\s+/).map(x => x.trim()).filter(Boolean).map(r => { const w = r.split(/\s+/); const v = w.shift(); return v + '&' + w.join(' ').replace(/,$/, ''); });
      s = s.slice(0, st) + ' cases(' + rows.join(',').replace(/\s+/g, '') + ')' + rest.slice(end);
    } }
  const ops = 'sum|summation|product|prod|union|intersection|integral|int';
  // big operators with limits
  const guessVar = (rest) => { const m = rest.match(/^[^.;:]{0,30}?[A-Za-z]_\(?([a-z])\b/); return m ? m[1] : (/^\s*(?:of\s+)?\S*\b(k|j|n)\b/.test(rest) ? RegExp.$1 : 'i'); };
  const TO = '(?:to|up to|through|until|till|->|→)';
  const bigLim = (op, v, lo, hi, rest) => {
    op = BIG_OPS[op.toLowerCase()];
    lo = lo.replace(/(\.{2,3}|…)$/, '').trim(); hi = hi.replace(/(\.{2,3}|…)$/, '');
    let sub = lo;
    if (op !== 'integral') {
      if (v) sub = v + '=' + lo;
      else if (!/[=∈<>]/.test(lo) && /^[-\d]/.test(lo)) sub = guessVar(rest) + '=' + lo;
    }
    return op + '_(' + sub.replace(/\s+/g, '') + ')^(' + hi + ')';
  };
  // "sum of x_i from i=1 to n" -> limits first
  s = s.replace(new RegExp('\\b(' + ops + ')\\s+of\\s+(.{1,40}?)\\s+(?:from|for)\\s+(?:([A-Za-z])\\s*(?:=|from)\\s*)?([^\\s,;:]+?)\\s+' + TO + '\\s+([^\\s,;:]+?)(?=[\\s,;:.]|$)', 'gi'),
    (m, op, body, v, lo, hi) => bigLim(op, v, lo, hi, body) + ' ' + body);
  // "sum from i=1 to n of", "sum from i = 1... to n", "sum over 1 to n", "sum i=1 to n", "sum for k from 0 to oo"
  s = s.replace(new RegExp('\\b(' + ops + ')\\s+(?:(?:from|over|for)\\s+)?(?:(?:all\\s+)?([A-Za-z])\\s*(?:=|from|in)\\s*)?([^\\s,;:]+?)(?:\\s*(?:\\.{2,3}|…))?,?\\s+' + TO + '\\s+([^\\s,;:]+?)(?:\\s+of)?(?=([\\s,;:.][\\s\\S]*)?$)', 'gi'),
    (m, op, v, lo, hi, rest) => bigLim(op, v, lo, hi, rest || ''));
  s = s.replace(new RegExp('\\b(' + ops + ')\\s+over\\s+(?:all\\s+)?([A-Za-z])\\s+in\\s+([^\\s,;:]+?)(?:\\s+of)?(?=[\\s,;:]|$)', 'gi'), (m, op, v, set) => BIG_OPS[op.toLowerCase()] + '_(' + v + '∈' + set + ')');
  s = s.replace(new RegExp('\\b(' + ops + ')\\s+over\\s+(?:all\\s+)?([^\\s,;:]+?)(?:\\s+of)?(?=[\\s,;:]|$)', 'gi'), (m, op, lo) => BIG_OPS[op.toLowerCase()] + '_(' + lo + ')');
  s = s.replace(/\b(integral|int)\s+of\s+(.{1,40}?)\s+from\s+([^\s,;:]+)\s+(?:to|until)\s+([^\s,;:]+?)(?=[\s,;:.]|$)/gi, (m, op, body, lo, hi) => 'integral_(' + lo + ')^(' + hi + ') ' + body);
  s = s.replace(/\b(lim|limit|limsup|liminf)\s+(?:as\s+)?([A-Za-z])\s*(?:goes to|tends to|approaches|->|→)\s*([^\s,;:]+?)(?:\s+of)?(?=[\s,;:]|$)/gi, (m, op, v, to) => (op.toLowerCase() === 'limit' ? 'lim' : op.toLowerCase()) + '_(' + v + '->' + to + ')');
  s = s.replace(/\b(max|min|sup|inf|argmax|argmin)\s+over\s+([^\s,;:]+?)(?:\s+of)?(?=[\s,;:]|$)/gi, (m, op, v) => op.toLowerCase() + '_(' + v + ')');
  // unary words
  s = s.replace(/\b(?:the\s+)?(?:square root|sqrt)\s+of\s+(\([^)]*\)|[^\s,;:.]+)/gi, (m, a) => 'sqrt(' + a.replace(/^\((.*)\)$/, '$1') + ')');
  s = s.replace(/\b(?:the\s+)?absolute value of\s+(\([^)]*\)|[^\s,;:.]+)/gi, (m, a) => 'abs(' + a.replace(/^\((.*)\)$/, '$1') + ')');
  // "expected value / variance / covariance of …" -> E[…], Var[…], Cov[…, …]
  const EW = { expectation: 'E', 'expected value': 'E', mean: 'E', variance: 'Var', covariance: 'Cov', correlation: 'Corr' };
  const ARG = '((?:\\((?:[^()]|\\([^()]*\\))*\\)|\\[(?:[^\\[\\]]|\\[[^\\[\\]]*\\])*\\])(?:[\\^_](?:\\{[^{}]*\\}|\\([^()]*\\)|[A-Za-z0-9]+))?|(?!a\\s)[A-Za-z](?![a-z])[A-Za-z0-9_^{}()|\'\\[\\]]*)'; // a symbol like X, X_n, X^2, g(X), e^R(X_0), or (…) / […] — not an ordinary word
  const unwrap = a => { if (/^\(.*\)$/.test(a) && balanced(a.slice(1, -1))) return a.slice(1, -1); if (/^\[.*\]$/.test(a) && balanced(a.slice(1, -1))) return a.slice(1, -1);
    const m = a.match(/^\[(.*)\]([\^_].*)$/); return m && balanced(m[1]) ? '(' + m[1] + ')' + m[2] : a; }; // E[[…]^n] reads as E[(…)^n]
  s = s.replace(new RegExp('\\b(?:the\\s+)?(covariance|correlation) (?:of|between)\\s+' + ARG + '\\s*(?:and|,)\\s*' + ARG + '(?=[\\s,;:.]|$)', 'gi'), (m, w, a, b) => EW[w.toLowerCase()] + '[' + unwrap(a) + ',' + unwrap(b) + ']');
  s = s.replace(new RegExp('\\b(?:the\\s+)?(expectation|expected value|variance) of\\s+' + ARG + '(?=[\\s,;:.]|$)', 'gi'), (m, w, a) => EW[w.toLowerCase()] + '[' + unwrap(a) + ']');
  // "prob of X > 3", "prob that X = x", "prob of (A)": P(…) (only the short "prob"; "probability of" stays words, like the live shortcut)
  s = s.replace(new RegExp('\\bprob (?:of|that)\\s+(\\((?:[^()]|\\([^()]*\\))*\\)|(?!a\\s)[A-Za-z](?![a-z])[A-Za-z0-9_^{}()|\']*(?:\\s*(?:<=|>=|!=|=|<|>|≤|≥|≠|\\bin\\b|∈)\\s*[-A-Za-z0-9_^{}().]+)?)(?=[\\s,;:.]|$)', 'gi'), (m, a) => 'P(' + (/^\(.*\)$/.test(a) && balanced(a.slice(1, -1)) ? a.slice(1, -1) : a) + ')');
  const qOk = (w) => { const c = tokCore(w); return isMathy(w) && !(/^[a-z]{3,}$/.test(c) && !GREEK_NAMES.has(c)); };
  s = s.replace(/\bfor (?:all|every|each)\s+(?=\S)/gi, (m, off, str) => qOk(str.slice(off + m.length).split(/\s/)[0]) ? '∀ ' : m);
  s = s.replace(/\bthere exists?\s+(?=\S)/gi, (m, off, str) => qOk(str.slice(off + m.length).split(/\s/)[0]) ? '∃ ' : m);
  s = s.replace(/\b(?:the\s+)?empty set\b/gi, '∅');
  s = s.replace(/\binfinity\b/gi, '∞');
  // accents: "theta hat", "x_hat", "p-hat", "Xbar", "phat", "thetahat" -> hat(theta) etc. ("what", "that", "chat", "a hat" stay words)
  s = s.replace(new RegExp('\\b(' + ACC_BASE + ')(\\s+|[_-])(hat|bar|tilde)(?![A-Za-z0-9])', 'g'), (m, a, sep, w) => /\s/.test(sep) && SENT_ARTICLES.has(a) ? m : w + '(' + a + ')');
  s = s.replace(new RegExp('\\b(' + ACC_BASE + ')(hat|bar|tilde)(?![A-Za-z0-9])', 'g'), (m, a, w) => ACCENT_STOP.test(m) ? m : w + '(' + a + ')');
  s = s.replace(new RegExp('(^|[\\s(=,])(hat|bar|tilde)\\s+(' + ACC_BASE + ')(?![A-Za-z0-9(])', 'g'), (m, pre, w, a) => pre + w + '(' + a + ')'); // "tilde X" too
  // postfix words on a math operand
  const post = (re, f) => { s = s.replace(re, (m, a, ...rest) => isMathy(a) ? f(a, ...rest) : m); };
  post(/(\S+)\s+squared\b/g, a => a + '^2');
  post(/(\S+)\s+cubed\b/g, a => a + '^3');
  post(/(\S+)\s+inverse\b/g, a => a + '^(-1)');
  post(/(\S+)\s+transpose\b/g, a => a + '^T');
  post(/(\S+)\s+prime\b/g, a => a + "'");
  post(/(\S+)\s+factorial\b/g, a => a + '!');
  post(/(\S+)\s+star\b/g, a => a + '^*');
  post(/(\S+)\s+(?:raised\s+)?to the (?:power of\s+)?(\([^)]*\)|[^\s,;:]+?)(?:th|st|nd|rd)?(?=[\s,;:.]|$)/g, (a, b) => a + '^(' + b.replace(/^\((.*)\)$/, '$1') + ')');
  post(/(\S+)\s+raised to\s+(?:the\s+)?(\([^)]*\)|[^\s,;:]+?)(?=[\s,;:.]|$)/g, (a, b) => a + '^(' + b.replace(/^\((.*)\)$/, '$1') + ')');
  post(/(\S+)\s+sub\s+([^\s,;:]+)/g, (a, b) => a + '_(' + b + ')');
  post(/(\S+)\s+choose\s+([^\s,;:]+)/g, (a, b) => 'binom(' + a + ',' + b + ')');
  // binary relation / operator phrases between two math operands
  for (let pass = 0; pass < 2; pass++) {
    for (const [ph, sym] of REL_PHRASES) {
      const re = new RegExp('(\\S+)(\\s+)' + ph.replace(/[.]/g, '\\.').replace(/ /g, '\\s+') + '(\\s+)(\\S+)', 'gi');
      s = s.replace(re, (m, a, w1, w2, b) => (isMathy(a) && isMathy(b) && !(ph === 'in' && !isStrongTok(tokCore(a)) && !isVarTok(tokCore(a)) && tokCore(a) !== 'A') && !((ph === 'over' || ph === 'times' || ph === 'plus' || ph === 'minus') && isNumTok(tokCore(a)) && isNumTok(tokCore(b)) && ph === 'over')) ? a + ' ' + sym + ' ' + b : m);
    }
  }
  return s;
}
const BRIDGE_WORDS = new Set(['iid', 'and']);
const BRIDGE = new Set(['dx', 'dy', 'dt', 'du', 'dv', 'dz', 'ds', 'dr', 'dp', 'dw']);
// Split plain text into text/math nodes, finding math without dollar signs.
function smartSplit(raw) {
  if (!raw) return [];
  const s = rewritePhrases(raw);
  const parts = s.split(/(\s+)/);
  const toks = [];
  const GRK = /^(\(?)(alpha|beta|gamma|delta|epsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|phi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Phi|Psi|Omega|[πλσμθαβγδεΩΣΛΓ])-([A-Za-z].*)$/;
  const parts2 = [];
  const GRK2 = new RegExp('^(' + GRK.source.slice(7, GRK.source.indexOf(')-(')) + ')(?![A-Za-z])(.*)$');
  for (const p of parts) {
    let g = p && p.match(GRK);
    if (!g) { parts2.push(p); continue; }
    parts2.push(g[1] + g[2]); let rest = g[3];
    for (;;) { const h = rest.match(GRK2); if (!h) { parts2.push('\u0000-' + rest); break; } parts2.push('\u0000-'); parts2.push(h[1]); rest = h[2].replace(/^-/, ''); if (!rest) break; if (!h[2].startsWith('-')) { parts2.push('\u0000' + h[2]); break; } }
  }
  for (let p of parts2) {
    if (!p) continue;
    if (p[0] === '\u0000') { p = p.slice(1); toks.push({ lead: '', core: p, trail: '', k: 'T', raw: p }); continue; }
    if (/^\s+$/.test(p)) { toks.push({ ws: true, v: p }); continue; }
    { const el = p.match(/^(\.{3}|…|\\[lc]?dots)([,;]?)$/); if (el) { toks.push({ lead: '', core: el[1], trail: el[2], k: 'E', raw: p }); continue; } }
    // split off leading unbalanced "(" and trailing punctuation/")"
    let lead = '', core = p, trail = '';
    while (core.length > 1 && /^[(\[{]/.test(core) && !balanced(core)) { lead += core[0]; core = core.slice(1); }
    const splitP = (c) => { const mm = c.match(/^(.*?)([.,;:!?]*)$/); let a = mm[1], b = mm[2]; if (b.startsWith('!') && /[A-Za-z0-9)\]]$/.test(a)) { const k = b.match(/^!+/)[0]; a += k; b = b.slice(k.length); } return [a, b]; };
    let m = splitP(core); core = m[0]; trail = m[1] + trail;
    while (core.length > 1 && /[)\]}]$/.test(core) && !balanced(core)) { trail = core.slice(-1) + trail; core = core.slice(0, -1); }
    m = splitP(core); core = m[0]; trail = m[1] + trail;
    let k = isStrongTok(core) ? 'M' : isVarTok(core) ? 'V' : isNumTok(core) ? 'N' : SENT_ARTICLES.has(core) ? (core !== 'I' && (/,/.test(trail) || /[\[{]/.test(lead)) ? 'V' : 'A') : BRIDGE.has(core) ? 'D' : BRIDGE_WORDS.has(core) ? 'B' : 'T';
    if (!core) k = 'T';
    toks.push({ lead, core, trail, k, raw: p });
  }
  const words = toks.filter(t => !t.ws);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.k === 'D') w.k = (i > 0 && words[i - 1].k !== 'T') ? 'M' : 'T';
  }
  const mathy = (x) => x && (x.k === 'M' || x.k === 'V' || x.k === 'N');
  for (let i = 0; i < words.length; i++) {
    const w = words[i], L = words[i - 1], R = words[i + 1];
    // "X_1, ..., X_n", "X_1 + ... + X_n", "k = 0, 1, ..., n"
    if (w.k === 'E') w.k = mathy(L) && mathy(R) && !/[.;:!?]/.test(L.trail) ? 'M' : 'T';
    // "log x", "ln y", "exp z"
    else if (w.k === 'T' && /^(log|ln|exp|sin|cos|tan)$/.test(w.core) && !w.lead && !w.trail && R && (R.k === 'V' || R.k === 'M')) w.k = 'M';
    // "(integral |f(x)|^r mu(dx))^1/r": integral before a formula is the sign
    else if (w.k === 'T' && /^(integral|int)$/.test(w.core) && !w.trail && R && R.k === 'M') w.k = 'M';
    // "each subset S", "the union of": after a determiner these are English nouns, not symbols
    else if (w.k === 'M' && /^(subset|supset|union|inter|nothing|empty|emptyset|indep)$/.test(w.core) && L && /^(a|an|the|each|every|any|some|this|that|its|their|one|no|An|The|Each|Every|Any|Some|This|That|Its|Their|One|No)$/.test(L.core) && !L.trail) w.k = 'T';
    // "nothing" / "empty" are English unless they sit next to an operator: "A cap B = nothing"
    if (w.k === 'M' && /^(nothing|empty)$/.test(w.core)) { const op = (x) => x && /^[=≠∈∉⊂⊆∩∪≈∼<>≤≥]$|^(!=|<=|>=|in|cap|cup|inter|union|setminus|subset|subseteq)$/.test(x.core); if (!op(L) && !op(R)) w.k = 'T'; }
    // "p. 42" / "pp. 10-12" is a page number, not a variable
    else if (w.k === 'V' && w.core === 'p' && w.trail === '.' && R && /^\d/.test(R.core)) w.k = 'T';
    // "b/c" means "because" in prose, but stays a fraction right next to an operator: "y = a + b/c"
    if (w.k === 'T' && /^(b\/c|b\/w|c\/o|w\/r)$/i.test(w.core)) { const OP = /^([-+−=*·×<>≤≥≈≠^]|<=|>=|!=)$/; if ((L && !L.trail && OP.test(L.core)) || (R && !w.trail && OP.test(R.core))) w.k = 'M'; }
  }
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.k === 'B') { // only joins two math operands: "X, Y iid N(0,1)"
      const L = words[i - 1], R = words[i + 1];
      const ok = L && R && (L.k === 'M' || L.k === 'V') && (R.k === 'M' || R.k === 'V') && !/[.;:!?]/.test(L.trail) && w.core === 'iid';
      w.k = ok ? 'M' : 'T';
    }
  }
  const out = []; let txt = '';
  const flushTxt = () => { if (txt) { out.push({ t: 'text', v: txt }); txt = ''; } };
  const W = toks; let i = 0;
  const sentEnd = (t) => /[.;:!?]/.test(t.trail);
  const depthOf = (str) => { let d = 0; for (const c of str) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; } return d; };
  while (i < W.length) {
    const t = W[i];
    if (t.ws || t.k === 'T') { txt += t.ws ? t.v : t.raw; i++; continue; }
    const run = [i];
    for (;;) {
      const cur = W[run[run.length - 1]];
      // a colon inside {x in R: |x|<1} or after "for all ε > 0, there exists N:" is part of the formula
      if (sentEnd(cur) && !(/^:$/.test(cur.trail) && (run.reduce((d, r) => d + depthOf(W[r].raw), 0) > 0 || run.some(r => /^[∀∃]$/.test(W[r].core))))) break;
      let k = run[run.length - 1] + 1; if (W[k] && W[k].ws) k++;
      const nx = W[k];
      if (nx && !nx.ws && nx.k === 'T') { // inside an open bracket? absorb words up to the matching close
        let d = 0; for (const r of run) d += depthOf(W[r].raw);
        if (d > 0 || (/\{/.test(nx.lead || '') && /^(=|∈|⊆|:=)$/.test(cur.core))) { // also "Omega = {HH, HT}"
          const extra = []; let ok = false;
          for (let q = k, n = 0; q < W.length && n < 10; q++) {
            if (W[q].ws) continue;
            n++; extra.push(q); d += depthOf(W[q].raw);
            if (d <= 0) { ok = true; break; }
            if (/[.;!?]/.test(W[q].trail)) break;
          }
          if (ok) { for (const e of extra) run.push(e); continue; }
        }
      }
      if (!nx || nx.ws || nx.k === 'T') break;
      if (/,/.test(cur.trail) && !(nx.k === 'M' || nx.k === 'V' || nx.k === 'N')) break;
      run.push(k);
    }
    const kinds = run.map(r => W[r].k);
    const onlyOps = run.every(r => /^[-−/*+=<>~|∣]+$/.test(W[r].core));
    const isMath = (kinds.includes('M') || kinds.includes('V')) && !onlyOps;
    let a0 = 0, a1 = run.length - 1;
    const isOp = (r) => /[=<>+\-−*/^_~|∈∉≤≥≠≈∼→⇒⇔×·∪∩⊆≡]/.test(W[r].core) || /^\\?(subseteq|subset|supseteq|setminus|notin|in|cup|cap|union|inter|leq|geq|neq|le|ge|ne|sim|approx|indep|cdot|times|pm|mp|circ|to|equiv|propto|otimes|oplus|cdots|dots|ldots|cong|equiv)$/.test(W[r].core);
    while (a0 < a1 && W[run[a0]].k === 'A' && !isOp(run[a0 + 1])) a0++;
    while (a1 > a0 && W[run[a1]].k === 'A' && !isOp(run[a1 - 1])) a1--;
    const rsrc = run.map(r => W[r].raw).join(' ').replace(/[.,;:!?]+$/, '');
    const setLike = /^\{.*\}$/.test(rsrc) || /^\(.*\]$/.test(rsrc) || /^\[.*\)$/.test(rsrc);
    if ((!isMath && !setLike) || (kinds.every(k => k === 'A' || k === 'N') && !setLike) || (a0 === a1 && W[run[a0]].k === 'A')) {
      for (let r = i; r <= run[run.length - 1]; r++) txt += W[r].ws ? W[r].v : W[r].raw;
      i = run[run.length - 1] + 1; continue;
    }
    for (let r = i; r < run[a0]; r++) txt += W[r].ws ? W[r].v : W[r].raw;
    let src = '', tailW = '';
    { // dangling operator at either end -> pull in the word next to it
      const STOPW = /^(the|an|of|to|in|is|are|was|be|and|or|but|so|if|then|that|this|it|we|you|for|on|at|by|with|as|let|where|when|since|because|not|no|than|which|has|have)$/i;
      const wordOk = (x) => x && !x.ws && x.k === 'T' && /^[A-Za-z]{2,14}$/.test(x.core) && !STOPW.test(x.core);
      const c0 = W[run[a0]].core;
      const hasOperand = run.slice(a0, a1 + 1).some(r => /[A-Za-z0-9]/.test(W[r].core));
      if (hasOperand && !W[run[a0]].lead && /^(=|≈|≤|≥|<=|>=|<|>|∝|:=|!=|≠|~~)$/.test(c0) || (/^[-+]$/.test(c0))) {
        let pl = run[a0] - 1, wsv = ''; if (W[pl] && W[pl].ws) { wsv = W[pl].v; pl--; }
        const Lw = W[pl];
        if (wordOk(Lw) && !Lw.lead && !Lw.trail && (/^[A-Z]{2,6}$/.test(Lw.core) || !/^[-+]$/.test(c0)) && txt.endsWith(Lw.raw + wsv)) { txt = txt.slice(0, -(Lw.raw + wsv).length); src = Lw.core + wsv; }
      }
      const c1 = W[run[a1]].core;
      if (hasOperand && a1 === run.length - 1 && /^([-+*/=<>≤≥≈∝×·]|<=|>=|!=|:=)$/.test(c1) && !W[run[a1]].trail) {
        let q = run[a1] + 1, wsv = ''; if (W[q] && W[q].ws) { wsv = W[q].v; q++; }
        const Rw = W[q];
        if (wordOk(Rw) && !Rw.lead) { tailW = wsv + Rw.core; run.push(q); a1 = run.length - 1; W[q]._tail = Rw.trail; }
      }
    }
    for (let r = run[a0]; r <= run[a1]; r++) src += W[r].ws ? W[r].v : W[r]._tail != null ? W[r].core : W[r].raw;
    // peel sentence punctuation and unbalanced brackets off the ends
    let before = '', after = '';
    for (let guard = 0; guard < 8; guard++) {
      let pm = src.match(/[.,;:!?]+$/);
      if (pm && pm[0].startsWith('!') && /[A-Za-z0-9)\]]$/.test(src.slice(0, -pm[0].length))) { const rest = pm[0].replace(/^!+/, ''); pm = rest ? [rest] : null; }
      if (pm) { after = pm[0] + after; src = src.slice(0, -pm[0].length); }
      let d = 0; for (const c of src) { if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--; }
      if (d < 0 && /[)\]}]$/.test(src)) { after = src.slice(-1) + after; src = src.slice(0, -1); continue; }
      if (d > 0 && /^[(\[{]/.test(src)) { before += src[0]; src = src.slice(1); continue; }
      if (!pm) break;
    }
    txt += before; flushTxt();
    out.push({ t: 'math', v: mathToLatex(src.trim()) });
    txt += after; if (W[run[a1]]._tail) txt += W[run[a1]]._tail;
    for (let r = run[a1] + 1; r <= run[run.length - 1]; r++) txt += W[r].ws ? W[r].v : W[r].raw;
    i = run[run.length - 1] + 1;
  }
  flushTxt();
  return out;
}

// Text-level parsing -> AST. Blocks: {type:'p', inl:[...]} | {type:'list', ordered, items:[[inl]]} | {type:'math', tex}
// Math is only what stands between $ … $. (Notes from before that, on a device that used "words" or "symbols", were drawn by guessing the
// math in plain words: the notebook turns AUTO_MATH on while it draws one of those blocks, until the block is edited.)
let AUTO_MATH = false;
let REAL_TEX = false; // text written by Claude: $ … $ is LaTeX exactly as written (no typing shortcuts)
function setRealTex(v) { REAL_TEX = !!v; }
function mathSrc(x) { return REAL_TEX && !/^[\uE0A0\uE0A1]/.test(x) ? tidyTex(x) : wordsToTex(x); }
function setAutoMath(v) { AUTO_MATH = !!v; }
// the formula that starts at the $ at i, or null when that $ is a dollar sign: a…b is what is between the $ … $, end is just after it
function mathAt(s, i) {
  const span = (a, b, end, disp) => { while (/\s/.test(s[a])) a++; while (/\s/.test(s[b - 1])) b--; return { at: i, a, b, end, disp }; };
  if (s[i + 1] === '$') { const k = s.indexOf('$$', i + 2); if (k > i + 2 && s.slice(i + 2, k).trim()) return span(i + 2, k, k + 2, true); } // $$ … $$ (LaTeX-style) is displayed math
  const next = (k) => { let j = s.indexOf('$', k); while (j > 0 && s[j - 1] === '\\' && s[j - 2] !== '\\') j = s.indexOf('$', j + 1); return j; }, num = /[0-9]/.test(s[i + 1] || ''); // (\$ inside a formula is a dollar sign)
  let j = next(i + 1); while (j > i && num && /[0-9]/.test(s[j + 1] || '')) j = next(j + 1); if (j < 0) return null;
  const inner = s.slice(i + 1, j); if (!inner.trim() || (num && /\s$/.test(inner))) return null; // "$5 and $10": dollars, not math
  return span(i + 1, j, j + 1, /^\s/.test(inner) && /\s$/.test(inner));
}
function mathRanges(s) {
  const out = []; if (!s.includes('$')) return out;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (c === '\\' && /[$^~]/.test(s[i + 1] || '')) i++; else if (c === '`') { const j = s.indexOf('`', i + 1); if (j > i) i = j; } else if (c === '$') { const m = mathAt(s, i); if (m) { out.push(m); i = m.end - 1; } } }
  return out;
}
function parseInline(s, opts) {
  const out = []; let i = 0, buf = '';
  // where a *bold*, _italic_, __underline__ or ==highlight== may end: not inside a formula ("_see $x_i$ now_")
  let ends = s; for (const m of mathRanges(s)) ends = ends.slice(0, m.at) + '\uFFFF'.repeat(m.end - m.at) + ends.slice(m.end);
  const pushText = () => { if (buf) { const parts = (opts && opts.plain) || !AUTO_MATH || REAL_TEX ? [{ t: 'text', v: buf }] : smartSplit(buf); if (parts.some(x => x.t === 'math')) wordsOf(buf, parts); for (const n of parts) out.push(n); buf = ''; } };
  while (i < s.length) {
    const c = s[i];
    if (c === '\\' && /[$^~]/.test(s[i + 1] || '')) { buf += s[i + 1]; i += 2; continue; } // \$, and \^ \~ where a plain one would start a script
    if (c === '$') {
      const m = mathAt(s, i);
      if (m) { pushText(); out.push({ t: m.disp ? 'dmath' : 'math', v: mathSrc(s.slice(m.a, m.b)), src: s.slice(m.a, m.b) }); i = m.end; continue; } // $…$ may hold the words you typed (words mode)
      buf += '$'; i++; continue;
    }
    if (c === '%' && s[i + 1] === '%' && s[i + 2] === '{') { // %%{c=red,s=lg}text%% — coloured / resized text (can nest)
      const cl = s.indexOf('}', i + 3); const spec = cl > 0 ? s.slice(i + 3, cl) : '';
      if (/^[a-z]=[A-Za-z0-9#-]+(,[a-z]=[A-Za-z0-9#-]+)*$/.test(spec)) {
        let d = 1, j = cl + 1; while (j < s.length) { if (s.startsWith('%%{', j)) { const c2 = s.indexOf('}', j + 3); if (c2 > 0) { d++; j = c2 + 1; continue; } } if (s.startsWith('%%', j)) { if (!--d) break; j += 2; continue; } j++; }
        if (!d) { pushText(); const o = {}; spec.split(',').forEach(x => { const q = x.split('='); o[q[0]] = q[1]; }); out.push({ t: 'sty', c: o.c || '', s: o.s || '', v: parseInline(s.slice(cl + 1, j), opts) }); i = j + 2; continue; }
      }
    }
    // ~sub~ and ^sup^: subscript / superscript as text (Nov 10: Σ~i=1~^n^, lim~n→∞~, x~i~^2^ — no formula needed)
    if ((c === '~' || c === '^') && s[i - 1] !== c && s[i + 1] === '{') { // ^{with spaces}^ (Google-Docs-style superscript / subscript)
      const j = s.indexOf('}' + c, i + 2);
      if (j > i + 2 && !/[\n$]/.test(s.slice(i + 2, j))) { pushText(); out.push({ t: c === '~' ? 'sub' : 'sup', v: parseInline(s.slice(i + 2, j), Object.assign({}, opts, { plain: true })) }); i = j + 2; continue; }
    }
    if ((c === '~' || c === '^') && s[i - 1] !== c && s[i + 1] && !/[ \t\r\n\u00a0~^$]/.test(s[i + 1])) {
      const m = s.slice(i + 1).match(c === '~' ? /^([^ \t\r\n\u00a0~^$]+)~/ : /^([^ \t\r\n\u00a0~^$]+)\^/); // (thin spaces allowed: e^−x²/2^)
      if (m && m[1] !== '\uE001' && s[i + 1 + m[0].length] !== c) { pushText(); out.push({ t: c === '~' ? 'sub' : 'sup', v: parseInline(m[1], Object.assign({}, opts, { plain: true })) }); i += m[0].length + 1; continue; }
    }
    // Claude's correction markers (handwriting → typed): ⟦fix: what you wrote ⟶ correct version⟧, ⟦added: …⟧, ⟦check: …⟧ —
    // own brackets, so underscores, $math$ and * inside can't break them (the old _[corrected: was …]_ italics did)
    if (c === '\u27E6') {
      const j = s.indexOf('\u27E7', i + 1); const mm = j > i ? s.slice(i + 1, j).match(/^\s*(fix|corrected|added|add|check)\s*:\s*([\s\S]*)$/i) : null;
      if (mm) {
        pushText(); const k = mm[1].toLowerCase(), body = mm[2].trim(); const node = { t: 'cfx', k: k === 'fix' || k === 'corrected' ? 'fix' : k === 'check' ? 'chk' : 'add', raw: s.slice(i, j + 1), old: '', note: '', v: [] };
        if (node.k === 'fix') { let at = body.indexOf('\u27F6'), w = 1; if (at < 0) { const m2 = body.match(/^((?:[^$]|\$[^$]*\$)*?)\s(?:→|->)\s/); if (m2) { at = m2[1].length; w = m2[0].length - m2[1].length; } else at = -1; } if (at >= 0) { node.old = body.slice(0, at).trim(); node.nsrc = body.slice(at + w).trim(); } else node.nsrc = body; node.v = parseInline(node.nsrc, opts); }
        else if (node.k === 'add') { node.nsrc = body; node.v = parseInline(body, opts); } else { node.note = body; node.nv = parseInline(body, opts); }
        out.push(node); i = j + 1; continue;
      }
    }
    if (c === '_' && s[i + 1] === '[' && /^_\[(corrected|added|check)\b/.test(s.slice(i, i + 12))) { // older notes: _[corrected: was …]_ (may hold _ or $…$)
      const j = s.indexOf(']_', i + 2);
      if (j > i) { pushText(); const inner = s.slice(i + 2, j); const k = /^corrected/.test(inner) ? 'fix' : /^added/.test(inner) ? 'add' : 'chk'; const body = inner.replace(/^\w+\s*:?\s*/, '').replace(/^was\s+/, ''); out.push({ t: 'cfx', k, legacy: 1, raw: s.slice(i, j + 2), old: k === 'fix' ? body : '', note: k === 'chk' ? body : '', nv: k === 'chk' ? parseInline(body, opts) : null, v: [] }); i = j + 2; continue; }
    }
    // **bold** (Claude's markdown; Nov 12 testing: 32 stored replies showed the asterisks)
    if (c === '*' && s[i + 1] === '*' && (i === 0 || !/[A-Za-z0-9*\\]/.test(s[i - 1])) && s[i + 2] && !/[\s*]/.test(s[i + 2])) {
      const j = ends.indexOf('**', i + 2);
      if (j > i + 2 && !/\s/.test(s[j - 1]) && s[j + 2] !== '*') { pushText(); out.push({ t: 'b', v: parseInline(s.slice(i + 2, j), opts) }); i = j + 2; continue; }
    }
    if (c === '*' && (i === 0 || /[\s(]/.test(s[i - 1])) && s[i + 1] && s[i + 1] !== ' ' && s[i + 1] !== '*') {
      const j = ends.indexOf('*', i + 1);
      if (j > i + 1 && s[j - 1] !== ' ' && s.slice(i + 1, j) !== '\uE001') { pushText(); out.push({ t: 'b', v: parseInline(s.slice(i + 1, j), opts) }); i = j + 1; continue; }
    }
    if (c === '_' && s[i + 1] !== '_' && (i === 0 || /[\s(]/.test(s[i - 1])) && s[i + 1] && s[i + 1] !== ' ') {
      const m = ends.slice(i + 1).match(/^([^_]*?[^\s_])_(?=$|[\s.,;:!?)])/);
      if (m) { pushText(); out.push({ t: 'i', v: parseInline(s.slice(i + 1, i + 1 + m[1].length), opts) }); i += m[0].length + 1; continue; }
    }
    if (c === '_' && s[i + 1] === '_' && s[i + 2] && s[i + 2] !== ' ') { const j = ends.indexOf('__', i + 2); if (j > i + 2) { pushText(); out.push({ t: 'u', v: parseInline(s.slice(i + 2, j), opts) }); i = j + 2; continue; } }
    if (c === '=' && s[i + 1] === '=' && s[i + 2] && s[i + 2] !== ' ' && s[i + 2] !== '=') {
      const j = ends.indexOf('==', i + 2);
      if (j > i + 2) { pushText(); let inner = s.slice(i + 2, j), col = 'yellow'; const cm = inner.match(/^\{(\w+)\}/); if (cm) { col = cm[1]; inner = inner.slice(cm[0].length); } out.push({ t: 'hl', c: col, v: parseInline(inner, opts) }); i = j + 2; continue; }
    }
    if (c === '@' && s[i + 1] === '[') { const j = s.indexOf(']', i + 2); if (j > i + 2) { pushText(); out.push({ t: 'ref', id: s.slice(i + 2, j) }); i = j + 1; continue; } }
    if (c === '?' && s[i + 1] === '?' && s[i + 2] && s[i + 2] !== '?') { const j = s.indexOf('??', i + 2); if (j > i + 2) { pushText(); out.push({ t: 'ask', v: parseInline(s.slice(i + 2, j), opts) }); i = j + 2; continue; } }
    if (c === '`') { const j = s.indexOf('`', i + 1); if (j > i) { pushText(); out.push({ t: 'code', v: s.slice(i + 1, j) }); i = j + 1; continue; } }
    buf += c; i++;
  }
  pushText();
  return out;
}
function parseNote(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  const blocks = []; let para = null, list = null;
  const endPara = () => { if (para) { blocks.push({ type: 'p', lines: para }); para = null; } };
  const endList = () => { if (list) { blocks.push(list); list = null; } };
  for (let k = 0; k < lines.length; k++) {
    let line = lines[k];
    // display math block spanning lines: a line that is exactly "$ ... $" handled inline; "$$" fences
    const li = line.match(/^([ \t\u00a0]*)(?:([-•◦▪☐☑])|(\+|\d+[.)]))\s+(.*)$/);
    if (li) {
      endPara();
      const ordered = !li[2]; const lvl = Math.min(5, Math.floor(li[1].replace(/\t/g, '  ').length / 2)); // two spaces (or a tab) per level
      const task = li[2] === '☐' ? 0 : li[2] === '☑' ? 1 : -1; // check-off boxes
      if (!list || (lvl === 0 && list.ordered !== ordered)) { endList(); list = { type: 'list', ordered, items: [], levels: [], kinds: [], checks: [] }; const n = ordered && /^\d+/.test(li[3]) ? parseInt(li[3], 10) : 1; if (n > 1) list.start = n; }
      list.items.push(parseInline(li[4])); list.levels.push(lvl); list.kinds.push(ordered); list.checks.push(task); continue;
    }
    if (!line.trim()) { endPara(); endList(); continue; }
    endList();
    if (!para) para = [];
    para.push(parseInline(line.trim()));
  }
  endPara(); endList();
  return blocks;
}
function escText(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\') { const m = s.slice(i).match(/^\\([A-Za-z]+|.)/); out += m[0]; i += m[0].length - 1; while (s[i + 1] === '{') { const e = (function (k) { let d = 0; for (let q = k; q < s.length; q++) { if (s[q] === '{') d++; else if (s[q] === '}') { d--; if (!d) return q; } } return s.length - 1; })(i + 1); out += s.slice(i + 1, e + 1); i = e; } continue; }
    if (ch === '{' || ch === '}') { out += '\\' + ch; continue; }
    if (ch === '%' || ch === '&' || ch === '#') { out += '\\' + ch; continue; }
    if (ch === '^') { out += '\\^{}'; continue; }
    if (ch === '$') { out += '\\$'; continue; } // a dollar sign in the words (math never reaches here)
    if (ch === '~') { out += '\\textasciitilde{}'; continue; }
    if (ch === '_') { out += '\\_'; continue; }
    out += ch;
  }
  return out.replace(/"([^"]+)"/g, "``$1''")
    .replace(/[≤≥≠→←⇒⇔∼≈∞∈∑∫λμσθαβγδεπρτφχψωΓΔΘΛΣΦΨΩℝℕℤ𝔼±×·⊥∪∩∅∀∃∂]/gu, m => '$' + mathToLatex(m) + '$');
}
// a list with nesting levels → nested markup (open / item / close callbacks)
const STY_COL = { red: 'B3261E', orange: 'B86E00', green: '2E7D32', blue: '2F5D8A', purple: '7A3E9D', gray: '7A828C', pink: 'C2185B', teal: '00796B' };
const STY_TEX = { sm: '\\small', lg: '\\large', xl: '\\Large' };
function nestList(b, f) {
  let h = '', depth = -1; const tags = [];
  b.items.forEach((it, k) => {
    const L = Math.min((b.levels && b.levels[k]) || 0, depth + 1); const ord = b.kinds ? b.kinds[k] : b.ordered;
    if (L > depth) { while (depth < L) { depth++; const t = depth === 0 ? b.ordered : ord; tags.push(t); h += f.open(t, depth === 0 ? b.start : 0, depth); } }
    else { h += f.endItem(); while (depth > L) { h += f.close(tags.pop()) + f.endItem(); depth--; } }
    h += f.item(it, depth, b.checks ? b.checks[k] : -1);
  });
  if (depth >= 0) { h += f.endItem(); while (tags.length) { h += f.close(tags.pop()); if (tags.length) h += f.endItem(); } }
  return h;
}
// a ~sub~ / ^sup^ for LaTeX / PDF: {}_{…} / {}^{…} in upright type (→ ∞ ≤ ≥ ≠ and Greek letters as symbols)
const SCRIPT_SYM = { '→': '\\to ', '∞': '\\infty ', '≤': '\\le ', '≥': '\\ge ', '≠': '\\ne ', '−': '-', '·': '\\cdot ' };
function scriptTex(nodes) {
  const t = inlText(nodes || []).replace(/\$/g, ''); let o = '';
  for (const ch of t) { if (ch === ' ') o += '\\ '; else if (SCRIPT_SYM[ch]) o += SCRIPT_SYM[ch]; else if (/[α-ωΑ-Ω]/.test(ch)) { const g = Object.keys(GREEK).find(k => GREEK[k] === ch.toLowerCase() && (ch === ch.toLowerCase()) === (k[0] === k[0].toLowerCase())); o += g ? '\\' + g + ' ' : ch; } else if (/[{}\\#%&_~^]/.test(ch)) o += '\\' + (ch === '\\' ? 'backslash ' : ch === '~' ? 'sim ' : ch === '^' ? 'wedge ' : ch); else o += ch; }
  return '\\mathrm{' + o + '}';
}
function inlToLatex(inl, ctx) {
  ctx = ctx || {};
  const a = []; for (let k = 0; k < inl.length; k++) { const n = inl[k], nx = inl[k + 1]; if ((n.t === 'sub' && nx && nx.t === 'sup') || (n.t === 'sup' && nx && nx.t === 'sub')) { const sb = n.t === 'sub' ? n : nx, sp = n.t === 'sup' ? n : nx; a.push({ t: '_ss', tex: '{}_{' + scriptTex(sb.v) + '}^{' + scriptTex(sp.v) + '}' }); k++; } else a.push(n); }
  return a.map(n => n.t === 'text' ? escText(n.v) : n.t === 'math' ? '$' + n.v + '$' : n.t === 'dmath' ? '\\[' + n.v + '\\]'
    : n.t === '_ss' ? '\\ensuremath{' + n.tex + '}' : n.t === 'sub' ? '\\ensuremath{{}_{' + scriptTex(n.v) + '}}' : n.t === 'sup' ? '\\ensuremath{{}^{' + scriptTex(n.v) + '}}'
    : n.t === 'b' ? '\\textbf{' + inlToLatex(n.v, ctx) + '}' : n.t === 'i' ? '\\emph{' + inlToLatex(n.v, ctx) + '}' : n.t === 'u' ? '\\uline{' + inlToLatex(n.v, ctx) + '}'
    : n.t === 'hl' ? (ctx.plain ? inlToLatex(n.v, ctx) : '\\hlc[' + n.c + ']{' + inlToLatex(n.v, ctx) + '}') : n.t === 'ref' ? (ctx.ref ? ctx.ref(n.id) : '??') : n.t === 'ask' ? '\\askq{' + inlToLatex(n.v, ctx) + '}'
    : n.t === 'code' ? '\\texttt{' + escText(n.v) + '}' : n.t === 'cfx' ? inlToLatex(n.v, ctx)
    : n.t === 'sty' ? (n.s && STY_TEX[n.s] ? '{' + STY_TEX[n.s] + ' ' : '') + (n.c && STY_COL[n.c] && !ctx.plain ? '\\textcolor[HTML]{' + STY_COL[n.c] + '}{' : '') + inlToLatex(n.v, ctx) + (n.c && STY_COL[n.c] && !ctx.plain ? '}' : '') + (n.s && STY_TEX[n.s] ? '}' : '') : '').join('');
}
function noteToLatex(src, ctx) {
  const blocks = parseNote(src);
  if (!blocks.length) return '\\mbox{}';
  return blocks.map(b => b.type === 'p' ? b.lines.map(l => inlToLatex(l, ctx)).join('\\\\\n')
    : nestList(b, { open: (o, st, d) => (d ? '\n' + '  '.repeat(d) : '') + '\\begin{' + (o ? 'enumerate' : 'itemize') + '}[nosep,leftmargin=1.4em' + (st > 1 ? ',start=' + st : '') + ']\n', close: (o) => '\\end{' + (o ? 'enumerate' : 'itemize') + '}', item: (it, d, ck) => '  '.repeat(d + 1) + '\\item' + (ck === 1 ? '[$\\boxtimes$] ' : ck === 0 ? '[$\\square$] ' : ' ') + inlToLatex(it, ctx), endItem: () => '\n' })).join('\n\n');
}
// every formula as plain LaTeX between $ … $ (no markers), for text that leaves the notes: Claude, the clipboard, files
function explicitTex(src) {
  if (Array.isArray(src)) return src.map(explicitTex);
  if (src && typeof src === 'object') return src.type === 'text' || src.content ? Object.assign({}, src, src.text ? { text: explicitTex(src.text) } : null, src.content ? { content: explicitTex(src.content) } : null) : src;
  if (typeof src !== 'string' || !/[\uE0A0\uE0A1]/.test(src)) return src;
  return src.replace(/(\$\s*)([\uE0A0\uE0A1](?:\\.|[^$\\])*?)(\s*\$)/g, (m, a, x, b) => a + wordsToTex(x) + b).replace(/[\uE0A0\uE0A1]/g, '');
}
function escHtml(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
// a correction marker: the corrected text, then a small ✎ (hover: what was written; click: keep / revert)
function cfxHtml(n, inl) {
  const tip = n.k === 'fix' ? 'Claude corrected this' + (n.old ? ' — you wrote: ' + n.old : '') : n.k === 'add' ? 'Claude added this step' : 'Claude wasn’t sure — check this';
  if (n.k === 'chk') return '<span class="cfx chk" data-cfx="chk" title="' + escHtml(tip) + '"><span class="cfm">⚑</span>' + (n.nv && n.nv.length ? ' <span class="cfn">' + inl(n.nv) + '</span>' : '') + '</span>';
  return '<span class="cfx ' + n.k + '" data-cfx="' + n.k + '" title="' + escHtml(tip) + '">' + inl(n.v) + '<sup class="cfm">' + (n.k === 'add' ? '+' : '✎') + '</sup></span>';
}
function noteToHtml(src, renderMath, ctx) {
  ctx = ctx || {};
  const blocks = parseNote(src);
  const pair = (a) => { const b = []; for (let k = 0; k < a.length; k++) { const n = a[k], nx = a[k + 1]; if ((n.t === 'sub' && nx && nx.t === 'sup') || (n.t === 'sup' && nx && nx.t === 'sub')) { b.push({ t: '_ss', sub: n.t === 'sub' ? n : nx, sup: n.t === 'sup' ? n : nx }); k++; } else b.push(n); } return b; }; // x~i~^2^ stacked
  const inl = (a) => pair(a).map(n => n.t === '_ss' ? '<span class="sss"><sub>' + inl(n.sub.v) + '</sub><sup>' + inl(n.sup.v) + '</sup></span>' : n.t === 'text' ? escHtml(n.v) : n.t === 'math' ? renderMath(n.v, false) : n.t === 'dmath' ? renderMath(n.v, true)
    : n.t === 'b' ? '<strong>' + inl(n.v) + '</strong>' : n.t === 'i' ? '<em>' + inl(n.v) + '</em>' : n.t === 'u' ? '<u>' + inl(n.v) + '</u>'
    : n.t === 'sub' ? '<sub>' + inl(n.v) + '</sub>' : n.t === 'sup' ? '<sup>' + inl(n.v) + '</sup>'
    : n.t === 'hl' ? '<mark class="hl hl-' + escHtml(n.c) + '">' + inl(n.v) + '</mark>' : n.t === 'ref' ? (ctx.ref ? ctx.ref(n.id) : '<span class="ref">@' + escHtml(n.id) + '</span>')
    : n.t === 'ask' ? '<span class="ask" title="Question for your teacher">' + inl(n.v) + '</span>' : n.t === 'code' ? '<code>' + escHtml(n.v) + '</code>'
    : n.t === 'cfx' ? cfxHtml(n, inl)
    : n.t === 'sty' ? '<span class="sty' + (n.c ? ' tc-' + escHtml(n.c) : '') + (n.s ? ' ts-' + escHtml(n.s) : '') + '">' + inl(n.v) + '</span>' : '').join('');
  const endsD = a => { let k = a.length - 1; while (k > 0 && a[k].t === 'text' && !a[k].v.trim()) k--; const n = a[k]; return !!n && (n.t === 'dmath' || (Array.isArray(n.v) && endsD(n.v))); }; // the line ends with a display formula: its line break adds no empty line
  return blocks.map(b => b.type === 'p' ? '<p>' + b.lines.map((l, i) => (i ? (endsD(b.lines[i - 1]) ? '<br class="dbr">' : '<br>') : '') + inl(l)).join('') + '</p>'
    : nestList(b, { open: (o, st) => o ? '<ol' + (st > 1 ? ' start="' + st + '"' : '') + '>' : '<ul>', close: (o) => o ? '</ol>' : '</ul>', item: (it, d, ck) => ck >= 0 ? '<li class="task' + (ck ? ' done' : '') + '"><span class="tbox" role="checkbox" aria-checked="' + (ck ? 'true' : 'false') + '" title="Tick / untick"></span><span class="tt">' + inl(it) + '</span>' : '<li>' + inl(it), endItem: () => '</li>' })).join('');
}
function collectInline(src, type) { const out = []; const walk = (a) => { for (const n of a) { if (n.t === type) out.push(n); if (Array.isArray(n.v)) walk(n.v); } }; for (const b of parseNote(src)) { if (b.type === 'p') b.lines.forEach(walk); else b.items.forEach(walk); } return out; }
function inlText(a) { return a.map(n => n.t === 'text' ? n.v : n.t === 'math' || n.t === 'dmath' ? '$' + n.v + '$' : Array.isArray(n.v) ? inlText(n.v) : '').join(''); }

// ---------------------------------------------------------------- PDF-side stream (for re-anchoring on a new PDF)
// pages: [{items:[{str, x, y, w, h}]}]  (top-left origin, PDF points)
function buildPdfStream(pages) {
  const chars = [], map = [];
  pages.forEach((pg, pi) => pg.items.forEach((it, ii) => {
    let k = 0; const total = [...it.str].length || 1;
    for (const ch of it.str) { const n = normChar(ch); for (const c of n) { chars.push(c); map.push([pi, ii, k / total, (k + 1) / total]); } k++; }
  }));
  return { text: chars.join(''), map, pages };
}
function pdfRectsFor(ps, s, e) {
  const rects = [];
  for (let k = s; k < e; k++) {
    const [pi, ii, f0, f1] = ps.map[k]; const it = ps.pages[pi].items[ii];
    const x0 = it.x + it.w * f0, x1 = it.x + it.w * f1;
    const last = rects[rects.length - 1];
    if (last && last[4] === pi && Math.abs(last[1] - it.y) < 2.5 && x0 - last[2] < 14) { last[2] = Math.max(last[2], x1); last[0] = Math.min(last[0], x0); last[3] = Math.max(last[3], it.y + it.h); }
    else rects.push([x0, it.y, x1, it.y + it.h, pi]);
  }
  return rects.map(r => [+r[0].toFixed(1), +r[1].toFixed(1), +r[2].toFixed(1), +r[3].toFixed(1), r[4]]);
}

const API = { scriptTex, isTexLike, setAutoMath, setRealTex, TY, FX, explicitTex, mathRanges, typstToTex, texToTypst, tyErrTex, tidyTex, slashFrac, isPureLatex, collectInline, inlText, parseInline, smartSplit, rewritePhrases, wordsToTex, lettersOf, buildTexStream, locate, texSpanFor, wrapRange, paragraphEnd, generate, parseEmbedded, mathToLatex, parseNote, noteToLatex, noteToHtml, buildPdfStream, pdfRectsFor, PREAMBLE_BLOCK };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.AnnCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
