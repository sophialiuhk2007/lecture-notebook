/* The text editor: typing in a block. Opening and closing a block for typing (startEdit, stopEdit), the keys (Enter, arrows, Backspace across blocks,
   shortcuts such as "def:" and "# "), code blocks, and bold, italic, highlight and colour (format) with the small bar at the selected words.
   app.js calls NBEditor(host) once. All it uses of the notebook is listed first; app.js reaches only what is returned at the end.
   Formulas are js/math.js; making, moving and copying whole blocks is js/blocks.js. Tests: tests/typing.test.js, tests/steady-edit.test.js, tests/modules.test.js. */
window.NBEditor = function (H) {
'use strict';
const $ = (id) => document.getElementById(id);
// small helpers
const { esc, now, STY_HEX, clone, isMac, MOD, lsSet, frozen, freezeMath } = H;
// the open note, undo
const { KINDS, PREFIX, PREFIX_DOT, state, snapBlock, snap, record, change, oneStep, undo, redo } = H;
// saving
const { Store } = H;
// messages, menus and dialogs
const { toast, closePops, openMenu, openInsertMenu, askHere, slashMenu, autoComplete, popKey, toggleHelp } = H;
// messages, menus and dialogs, made later, so read when needed: H.KEY, H.SHIFT
// the open note: text as shown, numbering
const { sortOrder, computeNums } = H;
// math
const { eqEditor, eqRefresh, eqStore, autoLink, RT, CLIP_SRC, openPalette, caretAt } = H;
// notes and blocks
const { rowsOf, imgSrc, viewHtml, renderBlock, renderAll, blocksEl } = H;
// blocks
const { newBlock, insertAfter, deleteBlocks, moveBlocks, convertBlocks, duplicateBlocks, setSel, clearSel, selIds, renderSelbar, copyBlocks, pasteCatcher, pasteBlocks,
  openFind, stepFind, tableAction } = H;
// courses, notes and outline
const { renderSide, markItems, openMarkMenu, Extras, Tidy } = H;
// comments and references
const { renderCmts, layoutCmts, addComment, closeCmt, hidePreview, clearArrows, drawArrowsFor, COARSE, SelBub } = H;
// Claude
const { selBlock, selBlocks, srcSpanOf, widgetDoc } = H;
// the top bar, made later, so read when needed: H.updateDocStat
// drawing, made later, so read when needed: H.Ink
// PDFs and the right panel, made later, so read when needed: H.Panel

// the languages a code block offers, and what ```name means (user, Nov 14)
const CODE_LANGS = ['python', 'r', 'julia', 'c', 'cpp', 'csharp', 'java', 'kotlin', 'swift', 'go', 'rust', 'javascript', 'typescript', 'html', 'css', 'json', 'yaml', 'sql', 'bash', 'ruby', 'php', 'lua', 'matlab', 'latex', 'markdown', 'text'];
const CODE_ALIAS = { py: 'python', python3: 'python', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c', 'c#': 'csharp', cs: 'csharp', js: 'javascript', jsx: 'javascript', node: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', golang: 'go', rs: 'rust', kt: 'kotlin', rb: 'ruby', yml: 'yaml', md: 'markdown', tex: 'latex', jl: 'julia', m: 'matlab', txt: 'text', plain: 'text', plaintext: 'text', xml: 'html' };
function codeLang(x) { x = String(x || '').trim().toLowerCase(); if (!x) return 'python'; return CODE_ALIAS[x] || x; }
function codeHtml(code, lang) { try { if (window.hljs && lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (e) {} return esc(code); }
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
      return h + '</table></div><div class="tbar">' + [['addrow', 'Add a row', 'M2 2.500h12v6H2zM8 11v4M6 13h4'], ['addcol', 'Add a column', 'M2.500 2v12h6V2zM11 8h4M13 6v4'], ['delrow', 'Delete this row', 'M2 2.500h12v6H2zM6 13h4'], ['delcol', 'Delete this column', 'M2.500 2v12h6V2zM11 8h4']].map(x => '<button class="ib" data-tb="' + x[0] + '" title="' + x[1] + '" aria-label="' + x[1] + '"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="' + x[2] + '"/></svg></button>').join('') + '</div></div>';
    }
    case 'image': {
      const img = b.img || {}; const has = img.asset || img.data;
      // laid out exactly like the rendered figure (image, then a centred "Figure n. caption" line); the caption is edited in place
      return '<div class="ed ip"><figure class="edfig"><div class="imgwrap">' + (has ? '<img src="' + esc(imgSrc(img)) + '" alt="" style="width:' + (img.w || 100) + '%">' : '<div class="imgph">' + (img.uploading ? 'Uploading…' : 'No image yet') + '</div>') +
        '<div class="imgbar" style="right:' + (has ? (100 - (img.w || 100)) / 2 : 0) + '%"><button class="btn" data-img="pick">' + (has ? 'Replace' : 'Choose image') + '</button>' + (has ? '<button class="btn" data-img="crop">Crop</button>' + '<button class="btn" data-img="size" aria-haspopup="true" title="Size">' + (img.w || 100) + '%</button>' : '') + '</div></div>' +
        '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> <span class="rt ip-cap" contenteditable="true" spellcheck="true" data-field="cap" data-single="1" data-ph="Caption (math works)">' + RT.html(img.cap || '') + '</span></figcaption></figure></div>';
    }
    case 'ink': return H.Ink.editorHtml(b);
    case 'widget': return '<div class="ed"><div class="row"><input type="text" data-field="ask" value="' + esc(b.ask || '') + '" placeholder="What should the interactive show?" style="flex:1"><button class="btn go" data-wg="regen">Rebuild</button>' + [320, 420, 560].map(h => '<button class="btn" data-wg="h" data-h="' + h + '">' + h + '</button>').join('') + '</div>' + viewHtml(b) + '</div>';
    case 'divider': return '<div class="ed"><hr class="div"></div>';
    default: return '<div class="ed ip">' + rt(state.asideMode && b.aside && !b.text ? 'Aside — ' + (isMac ? '⌘' : 'Ctrl+') + '↵ for a new aside block' : COARSE.matches ? 'Write here' : 'Write here, or type / for a heading, box or equation') + '</div>';
  }
}
function autoSize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
function wireEditor(el, b) {
  el.querySelectorAll('textarea').forEach(f => { autoSize(f); f._v0 = f.value; });
  el.querySelectorAll('.rt').forEach(d => RT.attach(d));
  { const f = el.querySelector('[data-eq]'); if (f) f._was = { v: f.value, text: b.text || '' }; }
  if (b.type === 'ink') H.Ink.wire(el, b.id, 'block');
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
function showCaret(f, room) { // room: this much free below it
  if (!f || !f.isConnected) return; const sc = $('scroll'), s = sc.getBoundingClientRect(), vv = window.visualViewport, fb = $('findbar');
  const top = s.top + (fb && !fb.hidden ? fb.offsetHeight : 0) + 16, bot = Math.min(s.bottom, vv ? vv.offsetTop + vv.height : s.bottom) - (room || 24); let q = RT.is(f) && caretRect();
  if (!q) { q = f.getBoundingClientRect(); const card = f.closest('.eqcard'); if (card) q = card.getBoundingClientRect();
    else if (f.classList.contains('ip-code')) { const c = getComputedStyle(f), lh = parseFloat(c.lineHeight) || 23, y = q.top + parseFloat(c.paddingTop) + lh * (f.value.slice(0, f.selectionEnd).split('\n').length - 1); q = { top: y, bottom: y + lh }; } }
  const d = q.bottom > bot ? Math.min(q.bottom - bot, q.top - top) : q.top < top ? q.top - top : 0; if (Math.abs(d) < 1) return;
  sc.scrollTop += Math.abs(d) > s.height / 2 ? q.top - s.top - 140 : d;
}
// a name and a statement written on a box's name line: "thm: Eve. Var(Y) = …" → true when the statement moved to the text
function splitName(b) {
  if (b.type !== 'box' || b.text || b.kind === 'proof') return false; const tl = String(b.title || '').match(/^((?:\$[^$]*\$|[^$.]|\.(?!\s))+)\.\s+(\S[\s\S]*)$/);
  if (tl && !/^[a-z]/.test(tl[2]) && !/(?:^|[\s.])(?:[A-Z]|St|vs|Dr|Mr|Prof|cf|e\.g|i\.e|resp|no|al)$/.test(tl[1])) { const nm = tl[1].trim(), ok = nm.length < 60 && nm.split(/\s+/).length < 8 && !/[=<>]|\b(?:is|are|be|has|have|let|if|then|suppose|for|assume)\b/i.test(nm); b.text = ok ? tl[2].trim() : b.title.trim(); b.title = ok ? nm : ''; }
  else if (/[^.]\.\s*$/.test(b.title || '')) { b.text = b.title.trim(); b.title = ''; } // a whole sentence written after "def:" is the statement, not a name
  return !!b.text;
}
function stopEdit(keepSel) {
  const id = state.editing; if (!id) return;
  const ic = H.Ink.ctl[id]; if (ic && ic.commitLabel) ic.commitLabel();
  const ed = $('b-' + id); RT.leave(ed); // finish a formula still being typed before the block closes
  state.editing = null; state.field = null; state.lastAuto = null; closePops();
  const b = state.blocks.get(id);
  if (b) {
    splitName(b);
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
  renderBlock(b); renderSelbar(); renderCmts(); renderSide(); H.updateDocStat();
  return true;
}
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
    const keep = ae && ae.closest('#side') ? [...document.querySelectorAll('.menu[data-side]')] : !ae || ae === document.body ? [...document.querySelectorAll('.menu')] : []; // a ⋯ menu just opened in the notes list, or on a comment, stays open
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
  if (f.tagName === 'TEXTAREA') { autoSize(f); f._new = !(e.inputType === 'historyUndo' && f.value === f._v0); if (!/^history/.test(e.inputType)) f._top = f.value; }
  state.lastAuto = null;
  if (field === 'text' && maybeShortcut(b, f)) return;
  if (field === 'kind') { blk.querySelector('.slot').innerHTML = ''; renderBlock(b); focusField(b.id, {}); }
  else refreshPreview(b);
  if (field === 'text' && f === document.activeElement) showCaret(f, /(?:^|\n)\s*(?:(?:[-•☐☑]|\d+[.)])\s)?$/.test(f.value.slice(0, f.selectionStart)) ? 80 : 0);
  Store.saveBlock(state.docId, b, 700);
  if (field === 'text' || field === 'title' || field === 'cap') { autoComplete(f); if (field === 'text') slashMenu(b, f); }
  clearTimeout(state.numT); state.numT = setTimeout(() => { computeNums(); renderSide(); H.updateDocStat(); layoutCmts(); }, 600);
});
// a shortcut begun on a later line of a text block ("# ", "def: ", "---"): what that line becomes, or null. Full words ("Definition: ", "Note: ") start sentences there
const LATER = /^(?:defn?|thm|prop|lem|cor|conj|ex|eg|pf|rmk|intu|motiv|mot|warn|prob|soln?|ask|tldr)$/i;
function laterShortcut(l) {
  let m; if ((m = l.match(/^(#{1,3})\s$/))) return 'h' + m[1].length; if (/^eq:\s$/i.test(l)) return 'math'; if (/^---$/.test(l)) return 'divider'; if (/^\|\s$/.test(l)) return 'table'; if (/^draw:\s$/i.test(l)) return 'ink';
  if ((m = l.match(/^```([\w+#.-]*)\s$/))) return 'code:' + codeLang(m[1]);
  return (m = l.match(/^([A-Za-z]+)([:.])\s$/)) && LATER.test(m[1]) && (m[2] === ':' || PREFIX_DOT.has(m[1].toLowerCase())) ? 'box:' + PREFIX[m[1].toLowerCase()] : null;
}
// the line the caret is on becomes a block of its own, of this type; the lines before and after it stay text. One undo step
function ownLine(id, f, type) {
  const b = state.blocks.get(id), v = f.value, c = f.selectionStart, ls = v.lastIndexOf('\n', c - 1) + 1, le = v.indexOf('\n', c), line = v.slice(ls, c), before = v.slice(0, ls).replace(/\s+$/, ''), after = le < 0 ? '' : v.slice(le).replace(/^\s*\n/, '').replace(/\s+$/, '');
  b.text = v; record('edit', state.editBefore || snap([id]), [id]); closePops(); state.editing = null; state.field = null; state.editBefore = null;
  const nid = oneStep('turn into', () => {
    change('turn into', [id], () => { b.text = before && autoLink(before, id); b.updated = now(); Store.saveBlock(state.docId, b, 0); }); const el = $('b-' + id), sl = el && el.querySelector('.slot'); if (sl) { sl.dataset.sig = ''; sl.style.minHeight = sl.style.paddingTop = sl.style.paddingBottom = sl.style.marginBottom = ''; }
    if (after) insertAfter(id, 'p', { text: after }, false); const n = before ? insertAfter(id, 'p', {}, false).id : id, [t, lang] = type.split(':');
    if (t === 'code') state.blocks.get(n).lang = lang; startEdit(n); if (t !== 'p') convertBlocks([n], t === 'code' ? t : type); if (t === 'divider') insertAfter(n, 'p'); return n;
  });
  if (type.startsWith('box:')) state.lastAuto = { id: nid, text: line, split: 1 }; return true;
}
function maybeShortcut(b, f) {
  if (b.type === 'box' && RT.is(f) && f.dataset.field === 'text' && !RT.curSrc()) { // on the last line of a box a theorem, proof, example or heading ends the box
    const v = f.value, ls = v.lastIndexOf('\n') + 1, l = v.slice(ls), t = f.selectionStart === v.length && v.slice(0, ls).trim() && /^(?:#{1,3}|(?:defn?|thm|prop|lem|cor|conj|ex|pf):)\s$/i.test(l) && laterShortcut(l); return t ? ownLine(b.id, f, t) : false; }
  if (b.type !== 'p') return false;
  if (RT.is(f)) { const v = f.value, c = f.selectionStart, ls = v.lastIndexOf('\n', c - 1) + 1, t = ls && c - ls < 20 && /^(\n|$)/.test(v.slice(c)) && !RT.curSrc() && laterShortcut(v.slice(ls, c)); if (t) return ownLine(b.id, f, t); }
  if (f.selectionStart !== f.value.length) return false;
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
  if (a.split) { state.lastAuto = null; undoPast(-1); return true; }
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
// words typed in the block and taken back with ⌘Z in its own fields: they are kept as a step to redo when the undoing goes on past the block
function takenBack(id) {
  const t = {}; $('b-' + id).querySelectorAll('[data-field="text"],[data-field="title"]').forEach(f => { const h = f._h, v = h ? h.i < h.st.length - 1 && h.st[h.st.length - 1].v : f._top; if (v && v !== f.value) t[f.dataset.field] = f.dataset.eq ? eqStore(v) : v; });
  const C = [...$('b-' + id).querySelectorAll('[data-cell]')].map(f => { const h = f._h, v = h ? h.i < h.st.length - 1 && h.st[h.st.length - 1].v : f._top; return v && v !== f.value ? [f.dataset.cell.split(','), v] : 0; }).filter(Boolean);
  if (C.length) { t.rows = rowsOf(state.blocks.get(id)).map(r => [...r]); for (const [[i, j], v] of C) if (t.rows[i]) t.rows[i][j] = v; }
  return Object.keys(t).length ? t : null;
}
// ⌘Z (⇧⌘Z) past the block's own typing: the note's last step, and the caret where that changed something. With no step left nothing happens, and a note keeps its first line
function undoPast(dir) {
  const id = state.editing, i = state.order.indexOf(id), J = b => JSON.stringify(b, (k, v) => k === 'updated' || v === '' ? undefined : v), dirty = state.editBefore && J(state.editBefore[id]) !== J(state.blocks.get(id));
  const L = dir < 0 ? state.undo : state.redo, e = L[L.length - 1], first = e && dir < 0 && e.before && state.order.every(x => x in e.before && !e.before[x]);
  if (dir > 0 ? dirty || !e || e.doc !== state.docId : !dirty && (!e || e.doc !== state.docId || first)) return;
  const was = new Map([...state.blocks].map(([k, b]) => [k, J(b)])), old = new Map([...state.blocks].map(([k, b]) => [k, b.text || ''])); if (!dirty) state.editBefore = null; if (dir < 0) { const t = takenBack(id); stopEdit(); if (t) { const m = snap([id]), z = snap([id]); Object.assign(z[id], t); state.redo = [{ label: 'edit', before: m, after: z, doc: state.docId }]; } undo(); } else redo();
  const ok = x => { const b = state.blocks.get(x); return b && /^(p|h[123]|box|math|code|table)$/.test(b.type); }, ch = state.order.filter(x => ok(x) && was.get(x) !== J(state.blocks.get(x))), to = ch.includes(id) ? id : ch[0] || (ok(id) ? id : state.order[Math.max(0, i - 1)]); if (!ok(to)) return;
  const t = state.blocks.get(to).text || '', o = old.get(to) || ''; let q = 0; while (q < t.length && q < o.length && t[t.length - 1 - q] === o[o.length - 1 - q]) q++; startEdit(to, ch.includes(to) && t !== o ? { caret: t.length - q } : {});
}
// out of an equation or a table: to the text under it, or a new line there
function eqOut(id) { const n = Extras.step(id, 1), b = n && state.blocks.get(n); if (b && b.type === 'p') startEdit(n, { at: 'start' }); else insertAfter(id, 'p'); }
blocksEl.addEventListener('keydown', e => {
  const cell = e.target.closest('[data-cell]');
  if (cell && e.key === 'Enter' && !MOD(e)) {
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
  if (f.dataset.eq && !MOD(e) && !e.altKey && !e.shiftKey && !e.isComposing) { const v = f.value, c = f.selectionStart, last = !v.slice(c).trim() && v.slice(0, c), eid = f.closest('.blk').dataset.id; // Tab after the last place, ↓ at the end and Enter on an empty last row leave the equation
    if (e.key === 'Tab' || (e.key === 'ArrowDown' && last !== false)) { e.preventDefault(); eqOut(eid); return; }
    if (e.key === 'Enter' && last && last.trim() && /\n[ \t]*$/.test(last) && (last.match(/\\begin\{/g) || []).length <= (last.match(/\\end\{/g) || []).length) { e.preventDefault(); f.setRangeText('', last.trimEnd().length, v.length, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); eqOut(eid); return; } }
  if (f.tagName === 'TEXTAREA' && MOD(e) && !e.altKey && e.key.toLowerCase() === 'z' && (e.shiftKey ? f._top == null : !f._new)) { e.preventDefault(); undoPast(e.shiftKey ? 1 : -1); return; }
  const blk = f.closest('.blk'); const id = blk.dataset.id; const b = state.blocks.get(id);
  const mod = MOD(e);
  if (mod && e.key === 'Enter') { e.preventDefault(); insertAfter(id, 'p'); return; }
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd') { e.preventDefault(); stopEdit(); duplicateBlocks([id]); return; }
  if (e.key === 'Escape') { e.preventDefault(); if (document.querySelector('.pop.ac,.pop.pal,.pop.ins,.menu')) { closePops(); return; } if (state.activeCmt && !state.editingCmt && [...document.querySelectorAll('.cmt.sel')].some(x => x.offsetParent)) { closeCmt(); return; } stopEdit(true); return; } // a menu open: Esc closes it first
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
  if (RT.is(f) && e.key === 'Tab' && !mod && !e.altKey) { // Tab / Shift+Tab on a list line: one level in / out; in other words the caret stays where it is
    const v = f.value, c = f.selectionStart, ls = v.lastIndexOf('\n', c - 1) + 1, m = v.slice(ls).match(/^([ \u00a0\t]*)(?:[-•◦▪☐☑+]|\d+[.)])\s/);
    if (m && !cell) { e.preventDefault(); RT.level(f, { v, c, ls, ind: m[1].length, len: m[0].length }, e.shiftKey ? -1 : 1); return; }
    if (!cell && (f.dataset.field === 'cap' || (f.dataset.field === 'text' && !(e.shiftKey && b.type === 'box')))) { e.preventDefault(); return; }
  }
  // ```python + Enter: a code block in that language (the space version is in maybeShortcut)
  if (e.key === 'Enter' && !e.shiftKey && !mod && b && b.type === 'p' && f.dataset.field === 'text') { const m = String(f.value || '').replace(/[\u200b\uFEFF]/g, '').match(/^\s*```([\w+#.-]*)\s*$/); if (m) { e.preventDefault(); b.text = ''; b.lang = codeLang(m[1]); convertBlocks([b.id], 'code'); return; }
    const v = f.value, c = f.selectionStart, l = /^(\n|$)/.test(v.slice(c)) && v.slice(v.lastIndexOf('\n', c - 1) + 1, c).match(/^```([\w+#.-]+)$/); if (l) { e.preventDefault(); ownLine(b.id, f, 'code:' + codeLang(l[1])); return; } }
  if (b.type === 'box' && f.dataset.field === 'text' && RT.is(f) && e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey && !e.isComposing) { // on an empty last line: out of the box
    const v = f.value, n = getSelection().focusNode, p = n && n.nodeType === 3 && !n.data.replace(/\uFEFF/g, '') && !n.nextSibling && n.previousSibling, list = p && p.nodeType === 1 && p.classList.contains('rtl'); // (the empty line under a list isn't in the text yet)
    if (list || (f.selectionStart === v.length && /\S[^\S\n]*\n\s*$/.test(v))) { e.preventDefault(); const nid = Extras.step(id, 1), nb = nid && state.blocks.get(nid); if (nb && nb.type === 'p' && !(nb.text || '').trim()) startEdit(nid); else insertAfter(id, 'p'); return; } }
  if (RT.is(f) && e.key === 'Enter' && !e.shiftKey && !mod) {
    const v = f.value, c = f.selectionStart, s = v.lastIndexOf('\n', c - 1) + 1; const line = v.slice(s, c);
    const lm = line.match(/^([ \u00a0\t]*)([-•◦▪☐☑+]|(\d+)([.)]))\s(.*)$/);
    if (lm) { e.preventDefault(); if (!lm[5].trim() && !v.slice(c).split('\n')[0].trim()) RT.level(f, { v, c, ls: s, ind: lm[1].length, len: lm[0].length, drop: 1 }, -1); // on an empty one: a level out, then out of the list
      else { const t = '\n' + lm[1] + (lm[3] ? (+lm[3] + 1) + lm[4] : lm[2] === '☑' ? '☐' : lm[2]) + ' '; RT.put(f, v.slice(0, c) + t + v.slice(f.selectionEnd), c + t.length); } return; }
  }
  if (cell && /^Arrow(Up|Down)$/.test(e.key) && !mod && !e.altKey && !e.shiftKey && !e.isComposing) { // to the cell above / below, then out of the table
    const dir = e.key === 'ArrowUp' ? -1 : 1, edge = caretEdge(f, dir), [i, j] = cell.dataset.cell.split(',').map(Number); if (!edge) return; e.preventDefault(); const to = blk.querySelector('[data-cell="' + (i + dir) + ',' + j + '"]');
    if (to) { const r = to.getBoundingClientRect(); focusField(id, { field: to.dataset.cell, cx: Math.min(edge.x, r.right - 2), cy: dir > 0 ? r.top + 10 : r.bottom - 10, noAtom: true }); }
    else if (dir > 0) eqOut(id); else { const nid = Extras.step(id, -1); if (nid) gotoBlock(nid, -1, edge.x); } return; }
  const atStart = f.selectionStart === 0 && f.selectionEnd === 0, atEnd = f.selectionStart === (f.value || '').length;
  if (/^\d$/.test(e.key) && !mod && !e.altKey && state.lastAuto && /\.\s$/.test(state.lastAuto.text || '') && !(f.value || '').length) revertAuto(id); // "Thm. 3 says…" is a sentence: the words come back, and the digit goes after them
  if (e.key === 'Backspace' && !mod && !e.altKey && state.lastAuto && !(f.value || '').length && revertAuto(id)) { e.preventDefault(); return; }
  if (e.key === 'Backspace' && !(f.value || '').length && f.dataset.field === 'text' && !(b.type === 'box' && b.title) && b.type !== 'table') {
    e.preventDefault(); const prev = Extras.step(id, -1); state.editing = null; deleteBlocks([id], 'delete empty block'); if (prev) startEdit(prev); return;
  }
  // Notion-style: the blocks behave like one page of text
  if (RT.is(f) && f.dataset.field === 'text' && !mod && !e.altKey && !cell) {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir); if (edge) { const nid = Extras.step(id, dir); if (nid) { e.preventDefault(); gotoBlock(nid, dir, edge.x); } return; } }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir, true); if (edge && state.order[state.order.indexOf(id) + dir]) { e.preventDefault(); selectAcross(f, dir); } return; }
    if (e.key === 'ArrowLeft' && (atStart || (RT.atMark(f) || {}).ls === 0) && !e.shiftKey) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } return; }
    if (e.key === 'ArrowRight' && atEnd && !e.shiftKey) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } return; }
    if (e.key === 'Backspace' && atStart && (f.value || '').length && !e.shiftKey) { if (mergeBlocks(id, -1)) e.preventDefault(); return; }
    if (e.key === 'Delete' && atEnd && !e.shiftKey) { if (mergeBlocks(id, 1)) e.preventDefault(); return; }
  }
  if (e.key === 'ArrowUp' && atStart && !e.shiftKey && !cell) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } }
  if (e.key === 'ArrowDown' && atEnd && !e.shiftKey && isTA(f) && !cell) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } }
  if (f.dataset.field === 'title' && e.key === 'Enter') { e.preventDefault(); const q = atEnd && clone(b);
    if (q && splitName(q)) { record('edit', state.editBefore || snap([id]), [id]); closePops(); state.editing = null; state.field = null; state.editBefore = null; change('edit', [id], () => { b.title = q.title; b.text = q.text; b.updated = now(); Store.saveBlock(state.docId, b, 0); }); blk.querySelector('.slot').dataset.sig = ''; renderAll(); startEdit(id); typeText(state.field, '\n'); return; }
    focusField(id, { field: 'text' }); return; }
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
  if (mod && k === 'f') { e.preventDefault(); if (H.Panel.reader && H.Panel.tab === 'read' && (H.Panel._overReader || (e.target.closest && e.target.closest('#rpanel')))) H.Panel.openFind(); else openFind(); return; }
  if (mod && k === 'g' && !e.altKey && !(e.target.closest && e.target.closest('#rpanel'))) { e.preventDefault(); if ($('findbar').hidden || !state.find.q) openFind(); else stepFind(e.shiftKey ? -1 : 1); return; } // next / previous match
  if (mod && (k === '/' || e.code === 'Slash') && !e.altKey) { if (e.defaultPrevented) return; e.preventDefault(); if (!inField && !document.querySelector('.modal') && commentCodeOutside()) return; toggleHelp(); return; }
  if (e.key === 'Escape') { closePops(); hidePreview(); $('help').hidden = true; if (!document.querySelector('.modal') && !inField) clearSel(); }
  if (document.querySelector('.modal')) return;
  if (inField) return;
  if (e.key === '?' && !mod && !e.altKey) { e.preventDefault(); toggleHelp(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); redo(); return; }
  if (mod && e.shiftKey && k === 'm') { e.preventDefault(); format('comment'); return; }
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

// ---------------------------------------------------------------- formatting + toolbar
function format(kind) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (kind === 'undo' || kind === 'redo') { // like the keys: the block's own typing first, then the note's last step
    const dir = kind === 'undo' ? -1 : 1; if (!f || document.activeElement !== f) { if (dir < 0) undo(); else redo(); return; }
    if (RT.is(f)) { if (!RT.undo(f, dir) && state.editing) undoPast(dir); } else if (f.tagName === 'TEXTAREA' && state.editing && (dir > 0 ? f._top == null : !f._new)) undoPast(dir); else document.execCommand(kind);
    return;
  }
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
    if (!bid) { toast('Click into a block (or select text in it) to comment'); return; } if (!quote && f) quote = window.Ask.hereWords();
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
for (const bar of [$('fmtbar'), $('typebar')]) bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
for (const bar of [$('fmtbar'), $('typebar')]) bar.addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return; const k = b.dataset.f;
  if (k === 'done') { stopEdit(); if (document.activeElement) document.activeElement.blur(); SelBub.soon(0); return; }
  if (k === 'ask') { askHere(); return; }
  if (k === 'more') { openMenu(b, moreFormat()); return; }
  if (k === 'symbols') { openPalette(); return; }
  if (k === 'block') { if (state.editing) H.openBlockMenu(state.editing, b, SelBub.rows()); return; }
  if (k === 'insert') { openInsertMenu(b, state.editing || state.order[state.order.length - 1]); return; }
  format(k); SelBub.soon(0);
});
function moreFormat() {
  const f = (kind, html, key) => ({ html: html + (key ? '<small class="key">' + key + '</small>' : ''), fn: () => format(kind) }), bar = k => { const x = document.querySelector('#topf [data-t=' + k + ']'); return !(x && x.offsetParent); }; // (only what the bar does not show)
  return [bar('underline') && f('underline', 'Underline', H.KEY + 'U'), { html: 'Highlight colour', sub: hlItems }, { html: 'Text colour and size', sub: styleItems },
    f('sup', 'Superscript', H.KEY + '.'), f('sub', 'Subscript', H.KEY + ','), f('code', 'Code', '`code`'), { sep: 1 },
    bar('ul') && f('ul', 'Bulleted list', H.KEY + H.SHIFT + '8'), f('ol', 'Numbered list', H.KEY + H.SHIFT + '7'), bar('task') && f('task', 'Checklist', H.KEY + H.SHIFT + '9'), { sep: 1 },
    { html: 'Symbols<small class="key">' + H.KEY + ';</small>', fn: openPalette }, f('ref', 'Link to a result', '@'), { html: 'Mark<small class="key">' + H.KEY + H.SHIFT + 'K</small>', sub: () => markItems() }].filter(Boolean);
}

// what app.js may use of this file
return {
  codeHtml, editorHtml, wireEditor, refreshPreview, startEdit, focusField, stopEdit, selectClick, revertAuto, undoPast, ownLine, typeText, format, codeMarks, markCode, moreFormat, caretRect, showCaret
};
};
