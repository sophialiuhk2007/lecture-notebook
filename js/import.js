/* Import: a LaTeX file (.tex) read into blocks. texToBlocks reads the text; importTex asks for the file and puts the blocks in a note.
   app.js calls NBImport(host) once. All it uses of the notebook is listed first. The other way round is js/export.js. Test: tests/modules.test.js. */
window.NBImport = function (host) {
'use strict';
// small helpers
const { now, uid, clone } = host;
// the open note, undo
const { KINDS, state, undo } = host;
// saving
const { Store } = host;
// messages, menus and dialogs
const { toast, modal } = host;
// notes and blocks
const { newBlock, openDoc, newTarget } = host;
// courses, notes and outline
const { renderSide } = host;
// Claude
const { insertBlocksAfter } = host;
// drawing
const { isInkDoc } = host;


// ---------------------------------------------------------------- import LaTeX (.tex) — problem sets, notes
const TEX_KIND = { theorem: 'thm', thm: 'thm', lemma: 'lem', lem: 'lem', proposition: 'prop', prop: 'prop', corollary: 'cor', cor: 'cor', conjecture: 'conj', conj: 'conj', definition: 'def', defn: 'def', def: 'def', dfn: 'def',
  example: 'ex', eg: 'ex', remark: 'rmk', rem: 'rmk', motivation: 'motiv', motiv: 'motiv', rmk: 'rmk', note: 'rmk', notation: 'rmk', observation: 'rmk', fact: 'prop', claim: 'claim', proof: 'proof', pf: 'proof',
  problem: 'prob', prob: 'prob', question: 'prob', exercise: 'prob', exer: 'prob', homework: 'prob', task: 'prob', hw: 'prob', solution: 'sol', sol: 'sol', soln: 'sol', answer: 'sol', ans: 'sol', hint: 'rmk', intuition: 'intu', warning: 'warn', summary: 'sum' };
const TEX_MATH_ENVS = new Set(['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*', 'displaymath', 'flalign', 'flalign*', 'alignat', 'alignat*', 'math']);
const TEX_CODE_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'code']);
const TEX_LIST_ENVS = new Set(['enumerate', 'itemize', 'description', 'compactenum', 'compactitem', 'parts', 'subparts', 'choices']);
function texMatchBrace(s, i) { if (s[i] !== '{') return -1; let d = 0; for (let k = i; k < s.length; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') { d--; if (!d) return k; } } return -1; }
function texMatchBracket(s, i) { if (s[i] !== '[') return -1; let d = 0; for (let k = i; k < s.length; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') d--; else if (c === ']' && d === 0) return k; } return -1; }
function texSkipWs(s, i) { while (i < s.length && /[ \t\n\r]/.test(s[i]) && !(s[i] === '\n' && /^\n[ \t]*\n/.test(s.slice(i)))) i++; return i; }
// read {..} argument at i (after optional spaces); returns [content, nextIndex] or null
function texArg(s, i) { const j = texSkipWs(s, i); if (s[j] === '{') { const e = texMatchBrace(s, j); if (e < 0) return null; return [s.slice(j + 1, e), e + 1]; } if (s[j] === '\\') { const m = s.slice(j).match(/^\\([A-Za-z]+|.)/); return [m[0], j + m[0].length]; } if (s[j] && /\S/.test(s[j])) return [s[j], j + 1]; return null; }
function texOpt(s, i) { const j = texSkipWs(s, i); if (s[j] === '[') { const e = texMatchBracket(s, j); if (e > 0) return [s.slice(j + 1, e), e + 1]; } return null; }
function texStripComments(src) { return src.replace(/\r/g, '').split('\n').map(l => { for (let i = 0; i < l.length; i++) { if (l[i] === '\\') { i++; continue; } if (l[i] === '%') return l.slice(0, i).replace(/\s+$/, '') + (i === 0 ? '\u0000' : ''); } return l; }).filter(l => l !== '\u0000').join('\n'); }
// \newcommand etc. → {name: {n, opt, body}}
function texMacros(src) {
  const defs = {}; let m; const re = /\\(?:re)?newcommand\*?|\\providecommand\*?|\\DeclareMathOperator\*?|\\DeclareRobustCommand\*?|\\def(?=\\)/g;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length; const op = m[0].startsWith('\\DeclareMathOperator'); let name, n = 0, opt = null, body;
    if (m[0] === '\\def') { const nm = src.slice(i).match(/^\\([A-Za-z]+)((?:#\d)*)/); if (!nm) continue; name = nm[1]; n = (nm[2].match(/#/g) || []).length; i += nm[0].length; const a = texArg(src, i); if (!a) continue; body = a[0]; re.lastIndex = a[1]; defs[name] = { n, body }; continue; }
    const a1 = texArg(src, i); if (!a1) continue; name = a1[0].replace(/^\\/, ''); if (!/^[A-Za-z]+$/.test(name)) continue; i = a1[1];
    if (op) { const b = texArg(src, i); if (!b) continue; defs[name] = { n: 0, body: '\\operatorname' + (m[0].endsWith('*') ? '*' : '') + '{' + b[0] + '}' }; re.lastIndex = b[1]; continue; }
    const o1 = texOpt(src, i); if (o1) { n = +o1[0] || 0; i = o1[1]; const o2 = texOpt(src, i); if (o2) { opt = o2[0]; i = o2[1]; } }
    const b = texArg(src, i); if (!b) continue; defs[name] = { n, opt, body: b[0] }; re.lastIndex = b[1];
  }
  return defs;
}
function texExpand(s, defs) {
  const names = Object.keys(defs); if (!names.length) return s;
  const re = new RegExp('\\\\(' + names.sort((a, b) => b.length - a.length).join('|') + ')(?![A-Za-z])', 'g');
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    s = s.replace(re, (all, nm, off, str) => all + '\u0001'); // mark positions
    let out = '', i = 0;
    while (i < s.length) {
      const k = s.indexOf('\u0001', i); if (k < 0) { out += s.slice(i); break; }
      const start = s.lastIndexOf('\\', k); const nm = s.slice(start + 1, k); out += s.slice(i, start); let j = k + 1; const d = defs[nm]; const args = [];
      let ok = true; if (d.n) { let first = 0; if (d.opt != null) { const o = texOpt(s, j); if (o) { args.push(o[0]); j = o[1]; } else args.push(d.opt); first = 1; } for (let a = first; a < d.n; a++) { const r = texArg(s, j); if (!r) { ok = false; break; } args.push(r[0]); j = r[1]; } }
      if (!ok) { out += '\\' + nm; i = k + 1; continue; }
      let body = d.body.replace(/#(\d)/g, (x, q) => args[+q - 1] != null ? args[+q - 1] : ''); if (/^[A-Za-z]/.test(s[j] || '') && /\\[A-Za-z]+$/.test(body)) body += ' ';
      out += body; i = j; changed = true;
    }
    s = out; if (!changed) break;
  }
  return s.replace(/\u0001/g, '');
}
// inline LaTeX → note text ($…$ math, *bold*, _italic_, __underline__, `code`)
function texInline(s, refs) {
  let out = '', i = 0;
  const fmt = { textbf: ['*', '*'], emph: ['_', '_'], textit: ['_', '_'], textsl: ['_', '_'], underline: ['__', '__'], uline: ['__', '__'], texttt: ['`', '`'], textsc: ['', ''], textrm: ['', ''], textsf: ['', ''], textnormal: ['', ''], mbox: ['', ''], text: ['', ''], textup: ['', ''], hbox: ['', ''], textmd: ['', ''] };
  const sym = { hfill: '\u2003', hss: '', ldots: '…', dots: '…', textellipsis: '…', LaTeX: 'LaTeX', TeX: 'TeX', S: '§', P: '¶', copyright: '©', textendash: '–', textemdash: '—', textbackslash: '\\', '%': '%', '&': '&', '#': '#', '_': '_', '{': '{', '}': '}', ' ': ' ', ',': ' ', ';': ' ', quad: ' ', qquad: '  ', '\\': '\n', newline: '\n', linebreak: '\n', par: '\n\n', textasciitilde: '~', textless: '<', textgreater: '>', '$': '\\$' };
  const DECL = { bf: '*', bfseries: '*', it: '_', itshape: '_', em: '_', sl: '_', slshape: '_', tt: '`', ttfamily: '`' };
  const wrapDecl = (mk, rest) => { const t = texInline(rest, refs); const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0]; const core = t.trim(); return core ? lead + mk + core + mk + trail : t; };
  const drop = new Set(['noindent', 'indent', 'centering', 'raggedright', 'raggedleft', 'small', 'large', 'Large', 'LARGE', 'huge', 'Huge', 'normalsize', 'footnotesize', 'scriptsize', 'tiny', 'smallskip', 'medskip', 'bigskip', 'newpage', 'clearpage', 'pagebreak', 'vfill', 'strut', 'null', 'maketitle', 'tableofcontents', 'item', 'nobreak', 'allowbreak', 'bfseries', 'itshape', 'normalfont', 'rmfamily', 'ttfamily', 'sffamily', 'selectfont', 'protect', 'relax', 'leavevmode', 'sloppy', 'ignorespaces', 'thispagestyle', 'pagestyle']);
  const dropArg = new Set(['label', 'vspace', 'hspace', 'vspace*', 'hspace*', 'index', 'thispagestyle', 'pagestyle', 'setlength', 'addtolength', 'phantomsection', 'pagenumbering', 'color', 'setcounter', 'addcontentsline', 'bibliographystyle', 'bibliography']);
  while (i < s.length) {
    const c = s[i];
    if (c === '$') { const dbl = s[i + 1] === '$'; const L = dbl ? 2 : 1; let j = i + L; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\' && (!dbl || s[j + 1] === '$'))) j++; const m = texMathClean(s.slice(i + L, j)); out += dbl ? '$ ' + m + ' $' : '$' + m + '$'; i = j + L; continue; }
    if (c === '\\' && (s[i + 1] === '(' || s[i + 1] === '[')) { const close = s[i + 1] === '(' ? '\\)' : '\\]'; const j = s.indexOf(close, i + 2); if (j > 0) { const m = texMathClean(s.slice(i + 2, j)); out += s[i + 1] === '(' ? '$' + m + '$' : '$ ' + m + ' $'; i = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); if (!mm) { i++; continue; } const nm = mm[1]; let j = i + mm[0].length;
      if (DECL[nm] != null) { if (s[texSkipWs(s, j)] === '{') { const a = texArg(s, j); out += wrapDecl(DECL[nm], a[0]); i = a[1]; continue; } out += wrapDecl(DECL[nm], s.slice(j)); break; }
      if (/^(hbox|vbox|vtop|mbox|makebox|framebox|fbox|parbox|raisebox|centerline|leftline|rightline)$/.test(nm)) { let k = j; const tm = s.slice(k).match(/^\s*(?:to|spread)\s*-?[\d.]+\s*[a-z]{2}/); if (tm) k += tm[0].length; while (true) { const o = texOpt(s, k); if (!o || s[texSkipWs(s, k)] !== '[') break; k = o[1]; } if (nm === 'parbox' || nm === 'raisebox') { const w = texArg(s, k); if (w) k = w[1]; } const a = texArg(s, k); if (a) { const t = texInline(a[0], refs); out += (nm === 'hbox' || nm === 'centerline' ? t.trim() + '\n' : t); i = a[1]; continue; } i = k; continue; }
      if (fmt[nm]) { const a = texArg(s, j); if (a) { const inner = texInline(a[0], refs).trim(); out += inner ? fmt[nm][0] + inner + fmt[nm][1] : ''; i = a[1]; continue; } }
      if (nm === 'ref' || nm === 'eqref' || nm === 'cref' || nm === 'Cref' || nm === 'autoref' || nm === 'pageref') { const a = texArg(s, j); if (a) { out += '\u0002' + a[0].split(',')[0].trim() + '\u0003'; i = a[1]; continue; } }
      if (nm === 'cite' || nm === 'citep' || nm === 'citet') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); out += '[' + (a ? a[0] : '') + (o ? ', ' + o[0] : '') + ']'; i = a ? a[1] : j; continue; }
      if (nm === 'multicolumn' || nm === 'multirow') { const a1 = texArg(s, j); const a2 = a1 && texArg(s, a1[1]); const a3 = a2 && texArg(s, a2[1]); if (a3) { out += texInline(a3[0], refs); i = a3[1]; continue; } }
      if (nm === 'url') { const a = texArg(s, j); if (a) { out += a[0]; i = a[1]; continue; } }
      if (nm === 'href') { const a = texArg(s, j); const b = a && texArg(s, a[1]); if (b) { out += texInline(b[0], refs) + ' (' + a[0] + ')'; i = b[1]; continue; } }
      if (nm === 'footnote') { const a = texArg(s, j); if (a) { out += ' (' + texInline(a[0], refs).trim() + ')'; i = a[1]; continue; } }
      if (nm === 'textcolor' || nm === 'colorbox') { const a = texArg(s, j); const b = a && texArg(s, a[1]); if (b) { out += texInline(b[0], refs); i = b[1]; continue; } }
      if (nm === 'hl' || nm === 'hlc') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { out += '==' + texInline(a[0], refs) + '=='; i = a[1]; continue; } }
      if (nm === 'includegraphics') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); out += '[image: ' + (a ? a[0] : '') + ']'; i = a ? a[1] : j; continue; }
      if (nm === 'paragraph' || nm === 'subparagraph') { const st = s[j] === '*' ? j + 1 : j; const a = texArg(s, st); if (a) { out += '*' + texInline(a[0], refs).trim() + '* '; i = a[1]; continue; } }
      if (dropArg.has(nm)) { let k = j; const o = texOpt(s, k); if (o) k = o[1]; const a = texArg(s, k); i = a ? a[1] : k; if (nm === 'setlength' || nm === 'addtolength' || nm === 'setcounter') { const b = texArg(s, i); if (b) i = b[1]; } continue; }
      if (sym[nm] != null) { out += sym[nm]; i = j; if (/^[A-Za-z]/.test(nm) && s[i] === ' ' ) i++; continue; }
      if (drop.has(nm)) { i = j; while (s[i] === ' ') i++; continue; }
      if (/^[`'^"~=.uvHtcdbk]$/.test(nm)) { const a = texArg(s, j); const ch = a ? a[0] : ''; out += ch.normalize ? ({ "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327' }[nm] ? (ch + { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327' }[nm]).normalize('NFC') : ch) : ch; i = a ? a[1] : j; continue; }
      // unknown command: keep its argument text, drop the command
      const a = s[texSkipWs(s, j)] === '{' ? texArg(s, j) : null; if (a) { out += texInline(a[0], refs); i = a[1]; } else i = j;
      continue;
    }
    if (c === '{') { const e = texMatchBrace(s, i); if (e > 0) { const inner = s.slice(i + 1, e); out += texInline(inner, refs); i = e + 1; continue; } i++; continue; }
    if (c === '}') { i++; continue; }
    if (c === '\n' || c === '\t') { out += ' '; i++; continue; }
    if (c === '~') { out += ' '; i++; continue; }
    if (c === '`' && s[i + 1] === '`') { out += '“'; i += 2; continue; }
    if (c === "'" && s[i + 1] === "'") { out += '”'; i += 2; continue; }
    if (c === '`') { out += '‘'; i++; continue; }
    if (c === '-' && s[i + 1] === '-' && s[i + 2] === '-') { out += '—'; i += 3; continue; }
    if (c === '-' && s[i + 1] === '-') { out += '–'; i += 2; continue; }
    if (c === '*' || (c === '_' && false)) { out += '\\*'.slice(1); i++; continue; }
    out += c; i++;
  }
  out = out.split(/(\$[^$]*\$)/).map((seg, k) => k % 2 ? seg : seg.replace(/(\d)\/(\d)/g, '$1\u2044$2')).join('');
  return out.split('\n').map(l => l.replace(/^[\s\u2003]+|[\s\u2003]+$/g, m => m.replace(/\u2003/g, '')).replace(/\s*\u2003[\s\u2003]*/g, ' — ')).join('\n').replace(/([^\s_*])([_*]{1,2})(?=[—–])/g, '$1$2 ').replace(/([—–])(?=[_*][^\s])/g, '$1 ');
}
function texMathClean(m) { return m.replace(/\\(?:label|tag\*?)\s*\{[^}]*\}/g, '').replace(/\\(?:nonumber|notag)\b/g, '').replace(/\s*\n\s*/g, ' ').trim(); }
// one display: lines → math block text (newline-separated rows, & kept)
function texDisplay(body, env) {
  let m = body.replace(/\\(?:label|tag\*?)\s*\{[^}]*\}/g, '').replace(/\\(?:nonumber|notag)\b/g, '');
  const inner = m.match(/^\s*\\begin\{(aligned|split|gathered|alignedat)\}(?:\{\d+\})?([\s\S]*)\\end\{\1\}\s*$/); if (inner) m = inner[2];
  if (/^alignat/.test(env || '')) m = m.replace(/^\s*\{\d+\}/, '');
  const rows = []; let depth = 0, cur = '';
  for (let i = 0; i < m.length; i++) { const c = m[i]; if (c === '\\' && m[i + 1] === '\\' && depth === 0) { rows.push(cur); cur = ''; i++; const o = m.slice(i + 1).match(/^\s*\[[^\]]*\]/); if (o) i += o[0].length; continue; } if (c === '\\') { cur += c + (m[i + 1] || ''); i++; continue; } if (c === '{') depth++; if (c === '}') depth--; if (/\\begin\{/.test(m.slice(i, i + 7))) { /* nested env rows stay */ } cur += c; }
  rows.push(cur);
  // keep nested matrices etc. intact: re-join rows that are inside a \begin…\end
  const out = []; let open = 0, buf = '';
  for (const r of rows) { buf = buf ? buf + ' \\\\ ' + r : r; open += (r.match(/\\begin\{/g) || []).length - (r.match(/\\end\{/g) || []).length; if (open <= 0) { out.push(buf); buf = ''; open = 0; } }
  if (buf) out.push(buf);
  return out.map(r => r.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('\n');
}
// block-level parse → items {type:'p'|'math'|'h1'|'h2'|'h3'|'box'|'list'|'code'|'table', ...}
function texItems(s, ctx, depth) {
  const items = []; let buf = ''; depth = depth || 0;
  const flush = () => { const t = buf.trim(); buf = ''; if (t) items.push({ type: 'p', tex: t, labels: [] }); };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(i))) { flush(); i = s.slice(i).match(/^\n[ \t]*(?:\n[ \t]*)+/)[0].length + i; continue; }
    if (c === '$' && s[i + 1] !== '$') { let j = i + 1; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\')) j++; buf += s.slice(i, j + 1); i = j + 1; continue; }
    if (c === '$' && s[i + 1] === '$') { const j = s.indexOf('$$', i + 2); if (j > 0) { flush(); items.push({ type: 'math', text: texDisplay(s.slice(i + 2, j)), labels: (s.slice(i + 2, j).match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); const nm = mm ? mm[1] : '';
      if (nm === '[') { const j = s.indexOf('\\]', i + 2); if (j > 0) { flush(); const body = s.slice(i + 2, j); items.push({ type: 'math', text: texDisplay(body), labels: (body.match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = j + 2; continue; } }
      if (nm === '(') { const j = s.indexOf('\\)', i + 2); if (j > 0) { buf += s.slice(i, j + 2); i = j + 2; continue; } }
      if (nm === 'verb' || nm === 'verb*') { const d = s[i + mm[0].length]; const j = s.indexOf(d, i + mm[0].length + 1); if (j > 0) { buf += '\\texttt{' + s.slice(i + mm[0].length + 1, j).replace(/([{}])/g, '') + '}'; i = j + 1; continue; } }
      const sec = { part: 'h1', chapter: 'h1', section: 'h1', subsection: 'h2', subsubsection: 'h3', 'part*': 'h1', 'chapter*': 'h1', 'section*': 'h1', 'subsection*': 'h2', 'subsubsection*': 'h3' }[nm];
      if (sec) { let j = i + mm[0].length; const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { flush(); const it = { type: sec, tex: a[0], labels: [] }; items.push(it); i = a[1]; const lb = s.slice(i).match(/^\s*\\label\{([^}]*)\}/); if (lb) { it.labels.push(lb[1]); i += lb[0].length; } continue; } }
      if (nm === 'label' && items.length && !buf.trim()) { const a = texArg(s, i + 6); if (a) { items[items.length - 1].labels.push(a[0]); i = a[1]; continue; } }
      if (nm === 'begin') {
        const a = texArg(s, i + 6); if (a) {
          const env = a[0].trim(); let j = a[1];
          // find the matching \end{env}
          const reB = new RegExp('\\\\(begin|end)\\s*\\{' + env.replace(/[*]/g, '\\*') + '\\}', 'g'); reB.lastIndex = j; let d = 1, mt, endAt = -1, endLen = 0;
          while ((mt = reB.exec(s))) { if (mt[1] === 'begin') d++; else if (!--d) { endAt = mt.index; endLen = mt[0].length; break; } }
          if (endAt < 0) { buf += s.slice(i, j); i = j; continue; }
          let body = s.slice(j, endAt); const next = endAt + endLen; const base = env.replace(/\*$/, '');
          const kind = ctx.kinds[base] || ctx.kinds[env];
          if (env === 'document') { flush(); items.push(...texItems(body, ctx, depth)); i = next; continue; }
          if (TEX_MATH_ENVS.has(env)) { flush(); items.push({ type: 'math', text: texDisplay(body, env), labels: (body.match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = next; continue; }
          if (TEX_CODE_ENVS.has(env)) { flush(); body = body.replace(/^\s*\[[^\]]*\]/, '').replace(/^\{[^}]*\}/, ''); items.push({ type: 'code', text: body.replace(/^\n/, '').replace(/\s+$/, ''), labels: [] }); i = next; continue; }
          if (TEX_LIST_ENVS.has(base)) { const o = texOpt(body, 0); let opt = ''; if (o && /^\s*\[/.test(body)) { opt = o[0]; body = body.slice(o[1]); } flush(); items.push({ type: 'list', env: base, opt, depth, items: texSplitItems(body).map(x => ({ label: x.label, items: texItems(x.body, ctx, depth + 1) })), labels: [] }); i = next; continue; }
          if (/^(tabular|tabularx|array|longtable)\*?$/.test(env)) { flush(); body = body.replace(/^\s*(\{[^}]*\})?\s*\{(?:[^{}]|\{[^{}]*\})*\}/, ''); const rows = body.split(/\\\\(?:\s*\[[^\]]*\])?/).map(r => r.replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '').trim()).filter(Boolean).map(r => r.split(/(?<!\\)&/).map(x => texInline(x.trim(), ctx.refs).trim())); if (rows.length) items.push({ type: 'table', rows, labels: [] }); i = next; continue; }
          if (/^(figure|table|wrapfigure)\*?$/.test(env)) { flush(); const tb = body.match(/\\begin\{tabular[\s\S]*\\end\{tabular\}/); if (tb) items.push(...texItems(tb[0], ctx, depth)); const cap = body.match(/\\caption(?:\[[^\]]*\])?\{([\s\S]*?)\}\s*(?:\\label|\\end|$)/); const g = body.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/); if (g || cap) items.push({ type: 'p', tex: '\\textit{[' + (g ? 'Figure: ' + g[1] : 'Table') + (cap ? ' — ' + cap[1] : '') + ']}', labels: [] }); i = next; continue; }
          if (kind) { flush(); let title = ''; const o = texOpt(body, 0); if (o && /^\s*\[/.test(body)) { title = o[0]; body = body.slice(o[1]); } const labels = []; body = body.replace(/^\s*\\label\{([^}]*)\}/, (x, l) => { labels.push(l); return ''; }); items.push({ type: 'box', kind, env: base, title, items: texItems(body, ctx, depth + 1), labels }); i = next; continue; }
          // any other environment (center, quote, minipage, …): keep its contents
          flush(); body = body.replace(/^\s*(\[[^\]]*\]|\{[^}]*\})+/, ''); items.push(...texItems(body, ctx, depth)); i = next; continue;
        }
      }
      if (mm) { buf += mm[0]; i += mm[0].length; continue; }
    }
    buf += c; i++;
  }
  flush();
  return items;
}
function texSplitItems(body) {
  const out = []; let cur = null, i = 0, depth = 0, envD = 0, start = 0;
  const push = (end) => { if (cur) { cur.body = body.slice(cur.from, end); out.push(cur); } };
  while (i < body.length) {
    const c = body[i];
    if (c === '\\') {
      const mm = body.slice(i).match(/^\\([A-Za-z]+|.)/); const nm = mm[1];
      if (nm === 'begin') envD++; else if (nm === 'end') envD--;
      if (nm === 'item' && depth === 0 && envD === 0) { push(i); let j = i + mm[0].length; let label = null; const o = texOpt(body, j); if (o && body[texSkipWs(body, j)] === '[') { label = texInline(o[0]).trim(); j = o[1]; } cur = { label, from: j }; i = j; continue; }
      i += mm[0].length; continue;
    }
    if (c === '{') depth++; else if (c === '}') depth--;
    i++;
  }
  push(body.length);
  return out;
}
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
function texLabelFor(list, k) {
  const o = list.opt || ''; const n = k + 1;
  const pat = (o.match(/label\s*=\s*\{?([^,}]*)/) || [])[1] || (/^[^=]*$/.test(o) ? o : '');
  const sub = (p) => p.replace(/\\alph\*?/, String.fromCharCode(96 + n)).replace(/\\Alph\*?/, String.fromCharCode(64 + n)).replace(/\\roman\*?/, ROMAN[k] || n).replace(/\\Roman\*?/, (ROMAN[k] || '' + n).toUpperCase()).replace(/\\arabic\*?/, n).replace(/[{}]/g, '');
  if (pat && /\\(alph|Alph|roman|Roman|arabic)/.test(pat)) return sub(pat).trim();
  if (pat && /^\(?[aAiI1][.)]?\)?$/.test(pat.trim())) { const p = pat.trim(); const ch = p.replace(/[().]/g, ''); const v = ch === 'a' ? String.fromCharCode(96 + n) : ch === 'A' ? String.fromCharCode(64 + n) : ch === 'i' ? ROMAN[k] : ch === 'I' ? (ROMAN[k] || '').toUpperCase() : '' + n; return p.replace(ch, v); }
  if (list.env === 'parts') return '(' + String.fromCharCode(96 + n) + ')';
  if (list.env === 'subparts') return '(' + (ROMAN[k] || n) + ')';
  if (list.depth >= 1 && /enumerate|compactenum/.test(list.env)) return list.depth >= 2 ? '(' + (ROMAN[k] || n) + ')' : '(' + String.fromCharCode(96 + n) + ')';
  return null;
}
// items inside a box → the box's note text
function texItemsToNote(items, ctx) {
  const parts = [];
  for (const it of items) {
    if (it.type === 'p') parts.push(texInline(it.tex, ctx.refs).split(/\n{2,}/).map(x => x.split('\n').map(l => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean).join('\n')).filter(Boolean).join('\n\n'));
    else if (it.type === 'math') parts.push('$ ' + (it.text.includes('\n') ? '\\begin{aligned}' + it.text.split('\n').map(r => r.includes('&') ? r : '&' + r).join(' \\\\ ') + '\\end{aligned}' : it.text) + ' $');
    else if (/^h\d$/.test(it.type)) parts.push('*' + texInline(it.tex, ctx.refs).trim() + '*');
    else if (it.type === 'code') parts.push(it.text.split('\n').map(l => '`' + l + '`').join('\n'));
    else if (it.type === 'table') parts.push(it.rows.map(r => r.join(' | ')).join('\n'));
    else if (it.type === 'box') { const K = KINDS[it.kind] || { label: it.env }; const inner = texItemsToNote(it.items, ctx); parts.push('_' + (it.kind === 'proof' ? (it.title ? texInline(it.title, ctx.refs).trim() : 'Proof') : K.label + (it.title ? ' (' + texInline(it.title, ctx.refs).trim() + ')' : '')) + '._ ' + inner); }
    else if (it.type === 'list') parts.push(texListToNote(it, ctx));
  }
  return parts.filter(Boolean).join('\n\n');
}
function texListToNote(list, ctx) {
  const lines = []; const numbered = /enumerate|compactenum|parts|subparts|choices/.test(list.env); const custom = list.items.some(x => x.label != null) || (numbered && texLabelFor(list, 0));
  list.items.forEach((x, k) => {
    const body = texItemsToNote(x.items, ctx).replace(/\n\n+/g, '\n');
    if (custom) { const lab = x.label != null ? x.label : texLabelFor(list, k) || (numbered ? (k + 1) + '.' : '•'); lines.push((list.env === 'description' && x.label ? '*' + lab + '*' : lab) + ' ' + body); }
    else lines.push((numbered ? (k + 1) + '. ' : '- ') + body.replace(/\n/g, ' '));
  });
  return custom ? lines.join('\n\n') : lines.join('\n');
}
// whole document → { title, author, blocks:[spec] }
// split the body into top-level pieces (paragraphs, environments, displays, headings) without expanding macros
function texChunks(s) {
  const out = []; let st = 0, i = 0;
  const cut = (a, b) => { const t = s.slice(a, b); if (t.trim()) out.push(t); };
  while (i < s.length) {
    const c = s[i];
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(i))) { cut(st, i); i += s.slice(i).match(/^\n[ \t]*(?:\n[ \t]*)+/)[0].length; st = i; continue; }
    if (c === '$' && s[i + 1] !== '$') { let j = i + 1; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\')) j++; i = j + 1; continue; }
    if (c === '$' && s[i + 1] === '$') { const j = s.indexOf('$$', i + 2); if (j > 0) { cut(st, i); cut(i, j + 2); i = st = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); const nm = mm ? mm[1] : '';
      if (nm === '[') { const j = s.indexOf('\\]', i + 2); if (j > 0) { cut(st, i); cut(i, j + 2); i = st = j + 2; continue; } }
      if (/^(part|chapter|section|subsection|subsubsection)\*?$/.test(nm)) { let j = i + mm[0].length; const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { cut(st, i); let e = a[1]; const lb = s.slice(e).match(/^\s*\\label\{[^}]*\}/); if (lb) e += lb[0].length; cut(i, e); i = st = e; continue; } }
      if (nm === 'begin') { const a = texArg(s, i + 6); if (a) { const env = a[0].trim(); const reB = new RegExp('\\\\(begin|end)\\s*\\{' + env.replace(/[*]/g, '\\*') + '\\}', 'g'); reB.lastIndex = a[1]; let d = 1, mt, end = -1; while ((mt = reB.exec(s))) { if (mt[1] === 'begin') d++; else if (!--d) { end = mt.index + mt[0].length; break; } } if (end > 0) { cut(st, i); cut(i, end); i = st = end; continue; } } }
      i += mm ? mm[0].length : 1; continue;
    }
    i++;
  }
  cut(st, s.length);
  return out;
}
function texSigOf(b) { return JSON.stringify([b.type, b.kind || '', b.text || '', b.title || '', b.rows || null, b.no || '']); }
function texToBlocks(src, opts) {
  opts = opts || {};
  src = texStripComments(src.replace(/[\u0000-\u0003]/g, '')); // (marks used below)
  const pre = src.includes('\\begin{document}') ? src.slice(0, src.indexOf('\\begin{document}')) : '';
  let body = src.includes('\\begin{document}') ? src.slice(src.indexOf('\\begin{document}') + 16, src.includes('\\end{document}') ? src.indexOf('\\end{document}') : undefined) : src;
  const defs = Object.assign({ indep: { n: 0, body: '\\perp\\!\\!\\!\\perp' }, independent: { n: 0, body: '\\perp\\!\\!\\!\\perp' }, iid: { n: 0, body: '\\overset{\\text{iid}}{\\sim}' } }, texMacros(pre + '\n' + body));
  for (const d of Object.values(defs)) d.body = d.body.replace(/\\mbox\s*\{\s*\\boldmath\s*\$([^$]*)\$\s*\}/g, '\\boldsymbol{$1}').replace(/\\boldmath\s*\$([^$]*)\$/g, '\\boldsymbol{$1}');
  // \newtheorem{env}{Label} → kind
  const kinds = Object.assign({}, TEX_KIND); let m; const reT = /\\(?:newtheorem|declaretheorem|newmdtheoremenv|newtcbtheorem)\*?\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}\s*(?:\[[^\]]*\])?\s*(?:\{([^}]*)\})?/g;
  while ((m = reT.exec(pre + body))) { const env = m[1].trim(); const label = (m[2] || env).toLowerCase().replace(/[^a-z ]/g, '').trim(); const k = TEX_KIND[label] || TEX_KIND[label.split(' ')[0]] || TEX_KIND[env.toLowerCase()]; if (k) kinds[env] = k; else if (!kinds[env]) kinds[env] = 'rmk'; }
  const title = ((pre + body).match(/\\title\s*(?:\[[^\]]*\])?\s*\{([\s\S]*?)\}\s*(?:\n|\\)/) || [])[1];
  const author = ((pre + body).match(/\\author\s*\{([^}]*)\}/) || [])[1];
  body = body.replace(/\\(?:re)?newcommand\*?\s*\{?\\[A-Za-z]+\}?(?:\s*\[[^\]]*\]){0,2}\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '').replace(/\\newtheorem\*?\{[^}]*\}(?:\[[^\]]*\])?\{[^}]*\}(?:\[[^\]]*\])?/g, '').replace(/\\(?:title|author|date)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '');
  const ctx = { kinds, refs: true };
  const specs = []; const lab = {}; let orphan = '';
  let chunkRaw = null, chunkFirst = true;
  const mk = (spec, labels) => { spec.id = uid('b'); (labels || []).forEach(l => lab[l] = spec.id); if (chunkRaw != null) { if (chunkFirst) { spec.tex = chunkRaw; if (orphan) { spec.texPre = orphan; orphan = ''; } chunkFirst = false; } else spec.texPart = 1; } specs.push(spec); return spec; };
  const tidy = (t) => t.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/ {2,}/g, ' ').trim();
  const items = [];
  texChunks(body).forEach((ch, ci) => { const its = texItems(texExpand(ch, defs), ctx, 0); its.forEach(x => { x.chunk = ch; x.ci = ci; }); if (!its.length) its.push({ type: 'nil', chunk: ch, ci, labels: [] }); items.push(...its); });
  let lastChunk = null, lastCi = -1;
  for (const it of items) {
    if (it.ci !== lastCi) { lastCi = it.ci; const n0 = specs.length; if (lastChunk != null && chunkFirst) orphan += (orphan ? '\n\n' : '') + lastChunk.trim(); lastChunk = it.chunk; chunkRaw = it.chunk.trim(); chunkFirst = true; }
    if (it.type === 'nil') continue;
    if (it.type === 'p') { const t = texInline(it.tex, ctx.refs); const paras = t.split(/\n{2,}/).map(x => x.split('\n').map(tidy).filter(Boolean).join('\n')).filter(Boolean); paras.forEach((p, k) => mk({ type: 'p', text: p }, k ? [] : it.labels)); }
    else if (/^h\d$/.test(it.type)) mk({ type: it.type, text: tidy(texInline(it.tex, ctx.refs)) }, it.labels);
    else if (it.type === 'math') mk({ type: 'math', text: it.text }, it.labels);
    else if (it.type === 'code') mk({ type: 'code', text: it.text, lang: '' }, it.labels);
    else if (it.type === 'table') mk({ type: 'table', rows: it.rows }, it.labels);
    else if (it.type === 'list') mk({ type: 'p', text: texListToNote(it, ctx) }, it.labels);
    else if (it.type === 'box') {
      let title = it.title ? tidy(texInline(it.title, ctx.refs)) : '';
      if (it.kind === 'proof') { title = title.replace(/^proof\s*/i, ''); if (title && !/^of\b/i.test(title)) title = '(' + title + ')'; if (/^\(.*\)$/.test(title)) title = title.slice(1, -1); }
      // a labelled equation or a table inside the box: the box is split around it (box text → numbered equation / table → box text),
      // so the equation keeps its number and \eqref points at it, not at the box
      const segs = [[]]; for (const x of it.items) { if ((x.type === 'math' && x.labels && x.labels.length) || x.type === 'table') segs.push(x, []); else segs[segs.length - 1].push(x); }
      const K = KINDS[it.kind] || {}; let first = true; const grp = segs.length > 1 ? uid('g') : null; const mkG = (sp, l) => { if (grp) sp._grp = grp; return mk(sp, l); };
      for (const seg of segs) {
        if (!Array.isArray(seg)) { if (seg.type === 'math') mkG({ type: 'math', text: seg.text }, seg.labels); else mkG({ type: 'table', rows: seg.rows }, seg.labels); continue; }
        if (!first && !seg.length) continue;
        const all = []; const walk = (xs) => xs.forEach(x => { (x.labels || []).forEach(l => all.push(l)); if (x.items) walk(x.items); }); walk(seg);
        if (!first && K.num && !(it.kind === 'prob' && title && /^\d+(\.\d+)*[a-z]?$/.test(title))) { const t = texItemsToNote(seg, ctx); if (t.trim()) mkG({ type: 'p', text: t }, all); continue; } // the rest of a numbered statement: text (a second box would get a new number)
        const sp = { type: 'box', kind: it.kind, text: texItemsToNote(seg, ctx) }; if (title && first) sp.title = title;
        if (it.kind === 'prob' && title && /^\d+(\.\d+)*[a-z]?$/.test(title)) { sp.no = title; delete sp.title; }
        if (first && it.kind === 'rmk' && it.env && !/^(remark|rem|rmk)$/i.test(it.env) && !title) sp.title = it.env.replace(/^./, c => c.toUpperCase());
        if (!first && it.kind === 'proof') sp.title = 'continued';
        mkG(sp, (first ? it.labels : []).concat(all)); first = false;
      }
    }
  }
  if (lastChunk != null && chunkFirst) orphan += (orphan ? '\n\n' : '') + lastChunk.trim();
  const post = orphan; chunkRaw = null;
  // "8.3 (Title)" / "Problem 3. …" paragraphs → Problem boxes (only when the file has no problem environments)
  if (!specs.some(x => x.type === 'box' && x.kind === 'prob')) {
    const reP = /^\s*\*?_?(?:(Problem|Exercise|Question|Prob\.?|Ex\.?|Q)\s*#?\s*)?(\d+(?:\.\d+)*[a-z]?)(?:\s*\(([a-z])\))?[.):]?_?\*?(?:\s+|$)([\s\S]*)$/i;
    for (const sp of specs) {
      if (sp.type !== 'p' || !sp.text) continue; const m = sp.text.match(reP); if (!m) continue; const word = !!m[1], dotted = /\./.test(m[2]);
      let rest = m[4].trim(); let title = '';
      const tm = rest.match(/^\(\s*([^()]*(?:\([^()]*\)[^()]*)*)\s*\)\s*([\s\S]*)$/); if (tm) { title = tm[1].replace(/^[*_]+|[*_]+$/g, '').trim(); rest = tm[2].replace(/^[.:]?\s*[*_]{0,2}\s*/, '').trim(); }
      else { const bm = rest.match(/^\*([^*]+)\*\s*([\s\S]*)$/); if (bm && (word || dotted)) { title = bm[1].replace(/[.:]\s*$/, ''); rest = bm[2]; } }
      if (!(word || (dotted && (title || rest.length > 15)))) continue;
      sp.type = 'box'; sp.kind = 'prob'; sp.no = m[2] + (m[3] ? '(' + m[3] + ')' : ''); if (title) sp.title = title; sp.text = rest; delete sp.tex; delete sp.texPart;
    }
  }
  let guess = '';
  if (!title) { const all = specs.slice(0, 4).map(x => (x.text || '')).join(' ').replace(/[*_`]/g, ''); const hw = all.match(/\b(Homework|Problem Set|Pset|PSet|Assignment|HW|Exam|Midterm|Quiz|Worksheet|Section)\s*#?\s*\d+[a-z]?\b/i); const crs = all.match(/\b(Stat|Statistics|Math|CS|Physics|Econ|AM|APMTH|ES|Chem|MCB|EC)\s*\d{2,3}[a-z]?\b/); if (hw) guess = (crs ? crs[0] + ' ' : '') + hw[0]; }
  // solution scaffolding
  if (opts.solutions) { const out = []; for (let k = 0; k < specs.length; k++) { out.push(specs[k]); if (specs[k].type === 'box' && specs[k].kind === 'prob' && !(specs[k]._grp && specs[k + 1] && specs[k + 1]._grp === specs[k]._grp)) { let j = k + 1; while (j < specs.length && specs[j].type === 'box' && specs[j].kind === 'rmk') j++; const nx = specs[j]; if (!(nx && nx.type === 'box' && (nx.kind === 'sol' || nx.kind === 'proof'))) out.push({ id: uid('b'), type: 'box', kind: 'sol', text: '' }); } } specs.length = 0; specs.push(...out); }
  specs.forEach(x => delete x._grp);
  // \ref{…} → live references
  const fix = t => t && t.replace(/\b(?:Theorem|Thm\.?|Lemma|Lem\.?|Proposition|Prop\.?|Corollary|Cor\.?|Definition|Def\.?|Problem|Prob\.?|Exercise|Example|Claim|Figure|Fig\.?|Equation|Eq\.?|Section|Sec\.?|§)\s*(?=\u0002)/g, '').replace(/\u0002([^\u0003]*)\u0003/g, (x, l) => lab[l] ? '@[' + lab[l] + ']' : '??');
  for (const s of specs) { if (s.text) s.text = fix(s.text); if (s.title) s.title = fix(s.title); if (s.rows) s.rows = s.rows.map(r => r.map(fix)); }
  // problems and solutions are exported in the notebook's own format; everything else keeps its original LaTeX
  for (const sp of specs) if (sp.type === 'box' && (sp.kind === 'prob' || sp.kind === 'sol')) { delete sp.tex; delete sp.texPart; }
  return { pre: src.includes('\\begin{document}') ? src.slice(0, src.indexOf('\\begin{document}')).trim() : '', post, title: title ? tidy(texInline(title)).replace(/\n/g, ' ') : guess, author: author ? tidy(texInline(author)) : '', blocks: specs };
}
function importTex(afterId) {
  const into = afterId !== undefined && state.docId && !isInkDoc();
  const m = modal('<div class="texim"><b>Import LaTeX</b>' +
    '<div class="row" style="gap:8px;margin-top:8px"><button class="btn" data-t="file">Choose .tex file…</button><span class="hint tfn"></span></div>' +
    '<textarea data-t="src" placeholder="Paste LaTeX" aria-label="LaTeX" spellcheck="false"></textarea>' +
    '<label><input type="checkbox" data-t="sol" checked> Add Solution boxes</label>' +
    (into ? '<div style="display:flex;gap:18px"><label><input type="radio" name="texwhere" value="new" checked> New note</label><label><input type="radio" name="texwhere" value="here"> Into this note</label></div>' : '') +
    '<div class="pxf"><div class="tprev hint" role="status"></div><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-t="go" disabled>Import</button></div></div>');
  const ta = m.querySelector('[data-t="src"]'); const go = m.querySelector('[data-t="go"]'); const pv = m.querySelector('.tprev'); let fname = '';
  const preview = () => { const t = ta.value; if (!t.trim()) { go.disabled = true; pv.textContent = ''; return; } try { const r = texToBlocks(t, {}); const c = {}; r.blocks.forEach(b => { const k = b.type === 'box' ? (KINDS[b.kind] || {}).label : b.type === 'math' ? 'equation' : /^h/.test(b.type) ? 'heading' : 'paragraph'; c[k] = (c[k] || 0) + 1; }); pv.textContent = r.blocks.length ? 'Found ' + Object.entries(c).map(([k, v]) => v + ' ' + k.toLowerCase() + (v > 1 ? (k.endsWith('s') ? 'es' : 's') : '')).join(', ') + (r.title ? ' — “' + r.title + '”' : '') : 'Nothing to import found.'; go.disabled = !r.blocks.length; } catch (e) { pv.textContent = 'Couldn’t read that LaTeX.'; go.disabled = true; } };
  let pt; ta.addEventListener('input', () => { clearTimeout(pt); pt = setTimeout(preview, 250); });
  m.querySelector('[data-t="file"]').addEventListener('click', () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.tex,.ltx,.txt,text/x-tex,text/plain'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; if (!/\.(tex|ltx|txt)$/i.test(f.name)) { fname = m.querySelector('.tfn').textContent = ta.value = ''; preview(); pv.textContent = 'Pick a .tex file.'; return; } fname = f.name.replace(/\.(tex|ltx|txt)$/i, ''); m.querySelector('.tfn').textContent = f.name; ta.value = await f.text(); preview(); }; inp.click(); });
  go.addEventListener('click', () => {
    const r = texToBlocks(ta.value, { solutions: m.querySelector('[data-t="sol"]').checked }); if (!r.blocks.length) return;
    const here = into && (m.querySelector('input[name="texwhere"]:checked') || {}).value === 'here'; m.remove();
    if (here) { r.blocks.forEach(b => { delete b.tex; delete b.texPre; delete b.texPart; }); insertBlocksAfter(afterId || state.order[state.order.length - 1], r.blocks, 'import LaTeX'); toast('Imported ' + r.blocks.length + ' blocks', 'Undo', undo); return; }
    const tg = newTarget(); const nm = { id: uid('d'), title: r.title || fname || 'Imported LaTeX', course: tg.course, created: now(), updated: now(), imported: fname || 'pasted' }; if (tg.section) nm.section = tg.section; if (r.pre) nm.tex = { pre: r.pre, post: r.post || '' };
    state.docs.set(nm.id, nm); Store.saveDoc(nm);
    let pos = 1024; const saved = []; for (const x of r.blocks) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); if (nb.tex != null || nb.texPart) nb.texSig = texSigOf(nb); nb.pos = pos; pos += 1024; Store.saveBlock(nm.id, nb, 0); saved.push(nb); }
    if (Store.mode !== 'db' && Store.local.docs[nm.id]) { Store.local.docs[nm.id].blocks = Object.fromEntries(saved.map(b => [b.id, clone(b)])); Store.persist(); }
    renderSide(); openDoc(nm.id); toast('Imported “' + nm.title + '” — ' + saved.length + ' blocks');
  });
  setTimeout(() => ta.focus(), 30);
}

// LaTeX pasted while typing (js/math.js): a theorem, proof or list → its blocks; anything else → null
function texPaste(t) {
  if (![...String(t || '').matchAll(/\\begin\{([A-Za-z]+)\*?\}/g)].some(m => TEX_KIND[m[1].toLowerCase()] || TEX_LIST_ENVS.has(m[1]))) return null;
  try { const L = texToBlocks(t, {}).blocks; L.forEach(b => { delete b.tex; delete b.texPre; delete b.texPart; }); return L.length ? L : null; } catch (e) { return null; }
}

// what app.js may use of this file
return {
  texSigOf, texToBlocks, importTex, texPaste
};
};
