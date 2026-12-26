/* Blocks, as wholes: making, moving, dragging, selecting, copying, pasting, turning one kind into another or into a comment, tables, pictures (adding,
   cropping), and find and replace.
   app.js calls NBBlocks(host) once. All it uses of the notebook is listed first; app.js reaches only what is returned at the end.
   Typing inside a block is js/editor.js. Tests: tests/shell.test.js, tests/typing.test.js, tests/modules.test.js. */
window.NBBlocks = function (H) {
'use strict';
const C = window.AnnCore, $ = (id) => document.getElementById(id);
// small helpers
const { esc, now, uid, BLOB, clone, lsGet } = H;
// the open note, undo
const { KINDS, TITLE_FIRST, TYPES, state, snap, record, change, undo } = H;
// saving
const { Store } = H;
// messages, menus and dialogs
const { toast, openMenu, askHere, turnItems, openBlockMenu } = H;
// the open note: text as shown, numbering
const { ordered, sortOrder, computeNums } = H;
// math
const { textToEq, eqToText, RT, viewSelCopy, kmacPlain } = H;
// notes and blocks
const { parseTable, rowsOf, renderBlock, renderAll, showEl } = H;
// comments and references
const { setCmtsHidden } = H;
// the text editor, made later, so read when needed: H.startEdit, H.focusField, H.stopEdit
// courses, notes and outline, made later, so read when needed: H.openMarkMenu, H.Extras
// the top bar, made later, so read when needed: H.TopBar
// drawing, made later, so read when needed: H.isInkDoc
// export, made later, so read when needed: H.copyNow, H.copyText


// ---------------------------------------------------------------- block ops
function newBlock(type, extra) {
  const b = Object.assign({ id: uid('b'), type: type, text: '', created: now(), mv: 2 }, extra || {});
  if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); }
  if (b.type === 'code' && !b.lang) b.lang = 'python';
  if (b.type === 'image' && !b.img) b.img = { w: 75 };
  if (b.type === 'table' && !b.rows) b.rows = [['', ''], ['', '']];
  if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: lsGet('nb.inkbg') || 'plain', strokes: [], shapes: [] };
  return b;
}
function posAfter(id) {
  const i = id ? state.order.indexOf(id) : state.order.length - 1;
  const a = i >= 0 ? state.blocks.get(state.order[i]).pos : 0;
  const nx = state.order[i + 1] ? state.blocks.get(state.order[i + 1]).pos : a + 2048;
  if (nx - a < 1e-6) { renumber(); return posAfter(id); }
  return (a + nx) / 2;
}
function renumber() { ordered().forEach((b, k) => { b.pos = (k + 1) * 1024; Store.saveBlock(state.docId, b, 300); }); }
function insertAfter(id, type, extra, edit) {
  if (!state.docId) return null;
  if (edit !== false && state.editing) H.stopEdit(); // (what was typed is an undo step of its own, before this one)
  const b = newBlock(type, extra); b.pos = posAfter(id);
  if (state.asideMode && !b.aside) b.aside = { t: now() };
  change('add block', [], () => { state.blocks.set(b.id, b); return [b.id]; }); sortOrder();
  H.Extras.fresh.add(b.id);
  Store.saveBlock(state.docId, b, 0);
  renderAll();
  if (edit !== false) {
    if (b.type === 'image' && !(b.img && (b.img.asset || b.img.data))) { state.imgTarget = b.id; $('fileIn').click(); H.startEdit(b.id); }
    else H.startEdit(b.id, b.type === 'box' && TITLE_FIRST.has(b.kind) && !b.title && !b.text ? { field: 'title' } : b.type === 'table' ? { field: '0,0' } : {});
  }
  return b;
}
// the empty line that pasted blocks take the place of
function dropBlock(id) { change('paste', [id], () => { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }); sortOrder(); renderAll(); }
function deleteBlocks(ids, label) {
  if (!ids.length) return;
  if (state.editing && ids.includes(state.editing)) { state.editing = null; state.field = null; }
  const prevId = state.order[Math.max(0, state.order.indexOf(ids[0]) - 1)];
  change(label || (ids.length > 1 ? 'delete ' + ids.length + ' blocks' : 'delete block'), ids, () => { for (const id of ids) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); } });
  sortOrder(); clearSel(); renderAll();
  if (label !== 'delete empty block') toast(ids.length > 1 ? ids.length + ' blocks deleted' : 'Block deleted', 'Undo', undo);
  return prevId !== ids[0] ? prevId : null;
}
// a heading moves with its section: everything up to the next heading of its level or above
const level = id => { const m = /^h([123])$/.exec((state.blocks.get(id) || {}).type); return m ? +m[1] : 0; };
function sectionOf(id) { const l = level(id), i = state.order.indexOf(id); let j = i + 1; if (l) while (state.order[j] && !(level(state.order[j]) && level(state.order[j]) <= l)) j++; return state.order.slice(i, j); }
function moveBlocks(ids, dir) {
  const l = ids.length === 1 ? level(ids[0]) : 0, sorted = l ? sectionOf(ids[0]) : state.order.filter(x => ids.includes(x)); if (!sorted.length) return;
  const first = state.order.indexOf(sorted[0]), last = state.order.indexOf(sorted[sorted.length - 1]);
  let j = dir < 0 ? first - 1 : last + 1; if (j < 0 || j >= state.order.length) return;
  if (l) { const top = k => level(state.order[k]) && level(state.order[k]) <= l; if (dir > 0) while (state.order[j + 1] && !top(j + 1)) j++; else { let k = j; while (k >= 0 && !top(k)) k--; if (k >= 0) j = k; } } // past the whole section beside it
  const other = (dir < 0 ? state.order.slice(j, first) : state.order.slice(last + 1, j + 1)).map(x => state.blocks.get(x));
  change('move', sorted.concat(other.map(b => b.id)), () => {
    const sel = sorted.map(x => state.blocks.get(x));
    const ps = sel.concat(other).map(b => b.pos).sort((a, b) => a - b);
    const seq = dir < 0 ? sel.concat(other) : other.concat(sel);
    seq.forEach((b, k) => { b.pos = ps[k]; Store.saveBlock(state.docId, b, 0); });
  });
  sortOrder(); renderAll();
  if (state.editing) H.focusField(state.editing, {}); else if (l) showEl($('b-' + ids[0]));
}
// ---------------------------------------------------------------- drag ⠿ to move blocks (v165)
let blkDrag = null, blkDragEnd = 0;
function blkDropTargets(d) { return [...$('blocks').children].filter(el => el.classList.contains('blk') && el.dataset.id && !d.set.has(el.dataset.id) && el.offsetParent && el.offsetHeight); }
function blkDragStart(d) {
  if (state.editing) H.stopEdit();
  d.ids = state.sel.has(d.id) && state.sel.size > 1 ? selIds() : sectionOf(d.id); d.sec = level(d.id) && !(state.sel.has(d.id) && state.sel.size > 1); d.set = new Set(d.ids); d.on = true;
  d.ids.forEach(id => { const el = $('b-' + id); if (el) el.classList.add('dragsrc'); });
  document.body.classList.add('blkdragging');
  d.line = document.createElement('div'); d.line.className = 'blkdrop'; d.line.hidden = true; document.body.appendChild(d.line);
  d.tag = document.createElement('div'); d.tag.className = 'blkdragtag'; d.tag.textContent = d.ids.length > 1 && !d.sec ? d.ids.length + ' blocks' : (/^(p|code|table|widget)$/.test(state.blocks.get(d.id).type) ? '' : (state.nums[d.id] || {}).label) || fromName(state.blocks.get(d.id)); document.body.appendChild(d.tag);
  try { d.h.setPointerCapture(d.pid); } catch (e) {}
  // keep scrolling while the pointer rests near the top / bottom edge
  d.timer = setInterval(() => { const sc = $('scroll'); if (!sc || d.cy == null) return; const r = sc.getBoundingClientRect(), m = 56;
    const v = d.cy < r.top + m ? -Math.ceil((r.top + m - d.cy) / 4) : d.cy > r.bottom - m ? Math.ceil((d.cy - (r.bottom - m)) / 4) : 0;
    if (v) { sc.scrollTop += v; blkDragMove(d); } }, 16);
}
function blkDragMove(d, e) {
  if (e) { d.cx = e.clientX; d.cy = e.clientY; }
  d.tag.style.left = (d.cx + 14) + 'px'; d.tag.style.top = (d.cy + 10) + 'px';
  const els = blkDropTargets(d); if (!els.length) { d.line.hidden = true; d.before = undefined; return; }
  let before = null; for (const el of els) { const r = el.getBoundingClientRect(); if (d.cy < r.top + r.height / 2) { before = el; break; } }
  d.before = before ? before.dataset.id : null; // null = after the last block
  const ref = before || els[els.length - 1], r = ref.getBoundingClientRect(), br = $('blocks').getBoundingClientRect();
  d.line.hidden = false; d.line.style.left = br.left + 'px'; d.line.style.width = br.width + 'px';
  d.line.style.top = Math.round((before ? r.top - 3 : r.bottom + 1)) + 'px';
}
function blkDragFinish(d, commit) {
  clearInterval(d.timer); if (d.line) d.line.remove(); if (d.tag) d.tag.remove();
  document.body.classList.remove('blkdragging'); (d.ids || []).forEach(id => { const el = $('b-' + id); if (el) el.classList.remove('dragsrc'); });
  try { d.h.releasePointerCapture(d.pid); } catch (e) {}
  if (!commit || d.before === undefined) return;
  // the blocks go between the block before the drop point and d.before (in the full order, so hidden blocks keep their place)
  const rest = state.order.filter(id => !d.set.has(id));
  const at = d.before ? rest.indexOf(d.before) : rest.length; if (at < 0) return;
  const newOrder = rest.slice(0, at).concat(d.ids, rest.slice(at));
  if (newOrder.join() === state.order.join()) return; // dropped where they already were
  const prevId = rest[at - 1], nextId = rest[at];
  let a = prevId ? state.blocks.get(prevId).pos : null, b = nextId ? state.blocks.get(nextId).pos : null;
  if (a != null && b != null && (b - a) / (d.ids.length + 1) < 1e-6) { renumber(); a = state.blocks.get(prevId).pos; b = state.blocks.get(nextId).pos; }
  const k = d.ids.length;
  change(k > 1 ? 'move ' + k + ' blocks' : 'move block', d.ids, () => {
    d.ids.forEach((id, i) => { const bl = state.blocks.get(id); if (!bl) return;
      bl.pos = a != null && b != null ? a + (b - a) * (i + 1) / (k + 1) : a != null ? a + 1024 * (i + 1) : b != null ? b - 1024 * (k - i) : 1024 * (i + 1);
      Store.saveBlock(state.docId, bl, 0); });
  });
  sortOrder(); renderAll();
  if (k > 1 && !d.sec) setSel(d.ids);
  d.ids.forEach(id => { const el = $('b-' + id); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } });
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('#blocks > .blk > .gut [data-g="handle"]'); if (!h || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const id = h.closest('.blk').dataset.id; if (!state.blocks.has(id) || (typeof H.isInkDoc === 'function' && H.isInkDoc())) return;
  blkDrag = { id, h, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, pid: e.pointerId, on: false };
}, true);
document.addEventListener('pointermove', e => {
  const d = blkDrag; if (!d || e.pointerId !== d.pid) return;
  if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; blkDragStart(d); }
  e.preventDefault(); blkDragMove(d, e);
}, { capture: true, passive: false });
document.addEventListener('pointerup', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) { blkDragEnd = Date.now(); blkDragFinish(d, true); } }, true);
document.addEventListener('pointercancel', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) blkDragFinish(d, false); }, true);
document.addEventListener('keydown', e => { const d = blkDrag; if (d && d.on && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); blkDrag = null; blkDragEnd = Date.now(); blkDragFinish(d, false); } }, true);
// the click that ends a drag doesn't also select the block
document.addEventListener('click', e => { if (Date.now() - blkDragEnd < 400 && e.target.closest && e.target.closest('[data-g="handle"]')) { e.stopPropagation(); e.preventDefault(); } }, true);
function convertBlocks(ids, type) {
  const made = [], add = (b, text, before) => { const i = state.order.indexOf(b.id), nb = newBlock('p', { text }); nb.pos = !before ? posAfter(b.id) : i > 0 ? posAfter(state.order[i - 1]) : b.pos - 1024; if (b.aside) nb.aside = clone(b.aside); state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0); made.push(nb.id); };
  change('turn into', ids, () => {
    for (const id of ids) {
      const b = state.blocks.get(id); if (!b) continue;
      const from = b.type, m = from === 'p' && !b.title && TITLE_FIRST.has(type.slice(4)) && /^\*([^*\n]+)\*[ ]*\n([\s\S]*)$/.exec(b.text || ''); if (m) { b.title = m[1]; b.text = m[2]; }
      // a box's name stays on the page: it becomes the heading, or a bold first line
      let name = from === 'box' && !type.startsWith('box:') && (b.title || '').trim();
      if (name) { if (b.kind === 'proof') name = 'Proof ' + (/^of\b/i.test(name) ? name : /^@\[[^\]]+\]$/.test(name) ? 'of ' + name : '(' + name + ')'); delete b.title; const bold = name.includes('*') ? name : '*' + name + '*', rest = (b.text || '').trim();
        if (type === 'p') b.text = bold + (rest ? '\n' + b.text : ''); else if (/^h[123]$/.test(type)) { b.text = name; if (rest) add(b, rest); } else add(b, bold, true); }
      if (type === 'math' && from !== 'math' && b.text) b.text = textToEq(b.text);
      else if (from === 'math' && type !== 'math' && b.text) b.text = eqToText(b.text);
      if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); } else { b.type = type; }
      if (b.type === 'code' && !b.lang) b.lang = 'python';
      if (b.type === 'image' && !b.img) b.img = { w: 75 };
      if (b.type === 'table' && !b.rows) b.rows = b.text ? parseTable(b.text) : [['', ''], ['', '']];
      if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] };
      b.updated = now(); Store.saveBlock(state.docId, b, 0);
      const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
    }
    return made;
  });
  if (made.length) sortOrder();
  const one = ids.length === 1 ? state.blocks.get(ids[0]) : null;
  if (one && state.editing === one.id) { renderAll(); state.editing = null; H.startEdit(one.id, one.type === 'box' && !one.title && TITLE_FIRST.has(one.kind) ? { field: 'title' } : {}); }
  else renderAll();
  if (one && one.type === 'image' && !(one.img.asset || one.img.data)) { state.imgTarget = one.id; $('fileIn').click(); }
}
// ---------------------------------------------------------------- 💬 a block becomes a comment, and back (v161)
// The block leaves the page and becomes a margin comment on the nearest block above it (or below, if it was first).
// The card keeps the colour and name of the type it was (Theorem, Equation, Code…); "↩ Block" puts it back as it was,
// with any edits made to the comment's text. One undo step either way.
const CMT_FROM_OK = new Set(['p', 'h1', 'h2', 'h3', 'math', 'box', 'code', 'table']);
function canBeComment(id) { const b = state.blocks.get(id); return !!(b && CMT_FROM_OK.has(b.type) && !b.pdf); }
function fromColor(f) {
  const k = f.kind || '';
  if (f.type === 'box') return k === 'def' ? 'var(--k-def)' : /^(thm|prop|lem|cor|conj|claim)$/.test(k) ? 'var(--k-thm)' : k === 'ex' ? 'var(--k-ex)' : k === 'pencil' ? 'var(--k-pencil)'
    : /^(warn|fix)$/.test(k) ? 'var(--k-warn)' : /^(rmk|intu)$/.test(k) ? 'var(--k-rmk)' : k === 'motiv' ? 'var(--k-motiv)' : k === 'ask' ? 'var(--ask)' : k === 'proof' ? 'var(--muted)' : 'var(--accent)';
  return /^h[123]$/.test(f.type) ? 'var(--accent)' : f.type === 'math' ? 'var(--tok-k)' : f.type === 'code' ? 'var(--tok-f)' : f.type === 'table' ? 'var(--tok-n)' : 'var(--muted)';
}
function fromName(f, full) {
  const t = f.type === 'box' ? ((KINDS[f.kind] || {}).label || 'Box') : ((TYPES.find(x => x[0] === f.type) || [])[1] || 'Text');
  if (!full) return t;
  const lab = f.type === 'box' ? (f.label || t) : f.type === 'math' && f.label ? 'Equation ' + f.label : t;
  return lab + (f.title && !lab.includes(f.title) ? ' (' + f.title + ')' : '');
}
const FENCE = '```';
function blockToCmtText(b) {
  if (b.type === 'math') return eqToText(b.text || '');
  if (b.type === 'code') return FENCE + (b.lang || '') + '\n' + (b.text || '') + '\n' + FENCE;
  if (b.type === 'table') return rowsOf(b).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  return b.text || '';
}
function cmtTextToBlock(nb, t) {
  if (nb.type === 'math') nb.text = textToEq(t);
  else if (nb.type === 'code') nb.text = t.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?```\s*$/, '');
  else if (nb.type === 'table') { const r = parseTable(t); if (r.length) { nb.rows = r; nb.text = ''; } }
  else nb.text = t;
}
function blocksToComments(ids) {
  ids = state.order.filter(x => ids.includes(x) && canBeComment(x));
  if (!ids.length) { toast('Text, headings, equations, boxes, code and tables can become comments'); return; }
  const gone = new Set(ids);
  // each block goes to the nearest block above that stays (else the nearest below)
  const plan = ids.map(id => { const i = state.order.indexOf(id); let host = null, below = false;
    for (let j = i - 1; j >= 0 && !host; j--) if (!gone.has(state.order[j])) host = state.order[j];
    if (!host) for (let j = i + 1; j < state.order.length && !host; j++) if (!gone.has(state.order[j])) { host = state.order[j]; below = true; }
    return { id, host, below }; });
  if (plan.some(x => !x.host)) { toast('A comment needs a block to sit next to — add another block first'); return; }
  if (state.editing) H.stopEdit();
  computeNums();
  const hosts = [...new Set(plan.map(x => x.host))]; const made = [];
  change(ids.length > 1 ? 'turn ' + ids.length + ' blocks into comments' : 'turn into comment', ids.concat(hosts), () => {
    for (const { id, host, below } of plan) {
      const b = state.blocks.get(id), hb = state.blocks.get(host); if (!b || !hb) continue;
      const keep = clone(b); delete keep.comments;
      const text = blockToCmtText(b);
      const c = { id: uid('c'), quote: '', text, who: 'me', created: now(),
        from: { id: b.id, type: b.type, kind: b.kind || null, title: b.title || '', label: (state.nums[id] || {}).label || '', below, text, block: keep } };
      made.push(c.id);
      hb.comments = (hb.comments || []).concat([c], b.comments || []); // the block's own comment threads move with it
      Store.saveBlock(state.docId, hb, 0);
      state.blocks.delete(id); Store.deleteBlock(state.docId, id);
    }
  });
  sortOrder(); clearSel();
  if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
  state.activeCmt = made[0] || null; renderAll();
  toast(ids.length > 1 ? ids.length + ' blocks turned into comments' : 'Turned into a comment — ↩ Block on the card puts it back', 'Undo', undo);
}
function commentToBlock(hb, c) {
  const f = c.from; if (!f || !f.block || !state.blocks.has(hb.id)) return;
  if (state.editing) H.stopEdit();
  const nb = clone(f.block); nb.id = state.blocks.has(f.id) ? uid('b') : f.id;
  if ((c.text || '') !== (f.text || '')) cmtTextToBlock(nb, c.text || ''); // edited while it was a comment: keep the edits
  // back where it was, if that spot is still next to the same block; else right after (or before) it
  const i = state.order.indexOf(hb.id), prev = state.blocks.get(state.order[i - 1]), next = state.blocks.get(state.order[i + 1]);
  const p0 = f.block.pos;
  if (!f.below) nb.pos = p0 > hb.pos && (!next || p0 < next.pos) ? p0 : posAfter(hb.id);
  else nb.pos = p0 < hb.pos && (!prev || p0 > prev.pos) ? p0 : ((prev ? prev.pos : hb.pos - 2048) + hb.pos) / 2;
  const thread = (c.replies || []).filter(r => r && r.text && !r.pending);
  if (thread.length) nb.comments = [{ id: uid('c'), quote: '', text: '', who: 'me', created: c.created, replies: thread }]; // its replies stay with it
  change('comment back to block', [hb.id], () => {
    hb.comments = (hb.comments || []).filter(x => x.id !== c.id); Store.saveBlock(state.docId, hb, 0);
    state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0);
    return [nb.id];
  });
  if (state.activeCmt === c.id) state.activeCmt = null;
  sortOrder(); renderAll();
  const el = $('b-' + nb.id); if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => el.classList.remove('flash'), 1500); }
  toast('Back in the notes as a ' + fromName(f), 'Undo', undo);
}
function duplicateBlocks(ids) {
  const sorted = state.order.filter(x => ids.includes(x)); let after = sorted[sorted.length - 1]; const made = [];
  for (const id of sorted) { const c = clone(state.blocks.get(id)); delete c.comments; c.id = uid('b'); c.pos = posAfter(after); state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('duplicate', before, made);
  renderAll(); setSel(made);
}

// ---------------------------------------------------------------- block selection
function setSel(ids, anchor) { state.sel = new Set(ids); state.selAnchor = anchor || ids[0] || null; document.querySelectorAll('.blk').forEach(el => el.classList.toggle('sel', state.sel.has(el.dataset.id))); renderSelbar(); }
function clearSel() { if (!state.sel.size) return; state.sel = new Set(); document.querySelectorAll('.blk.sel').forEach(el => el.classList.remove('sel')); renderSelbar(); }
function selIds() { return state.order.filter(id => state.sel.has(id)); }
function renderSelbar() {
  H.TopBar.soon();
  const bar = $('selbar'); const n = state.sel.size;
  if (n < 2 || state.editing) { bar.hidden = true; document.body.classList.remove('hasSelbar'); return; } // one block: its own menu has everything
  bar.hidden = false; document.body.classList.add('hasSelbar');
  bar.innerHTML = '<span class="cnt">' + n + ' blocks</span><button data-s="ask">Ask</button><button data-s="mark">Mark</button><button data-s="turn">Turn into</button><button data-s="copy">Copy</button><button data-s="del">Delete</button><button data-s="more" aria-label="More actions" title="More">⋯</button><button data-s="x" aria-label="Clear selection" title="Clear selection (Esc)">✕</button>';
}
$('selbar').addEventListener('mousedown', e => e.preventDefault());
$('selbar').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return; const ids = selIds();
  switch (b.dataset.s) {
    case 'ask': askHere(); break;
    case 'turn': openMenu(b, turnItems(ids)); break;
    case 'mark': H.openMarkMenu(b, ids); break;
    case 'copy': copyBlocks(ids); break;
    case 'del': deleteBlocks(ids); break;
    case 'more': openBlockMenu(ids[0], b); break;
    case 'x': clearSel(); break;
  }
});
function copyBlocks(ids, cut) {
  const blocks = ids.map(id => clone(state.blocks.get(id))); computeNums();
  // the clipboard gets what you see — references as their labels, math as LaTeX, no ==highlight== markup — plus formatted HTML;
  // state.clip keeps the blocks themselves for pasting them back into the notes
  const lab = (v) => String(v || '').replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m), pt = (v) => kmacPlain(lab(v).replace(/==(?:\{[a-z]+\})?([\s\S]*?)==/g, '$1'));
  const pl = [], hs = [];
  for (const b of blocks) {
    const v = $('b-' + b.id) && $('b-' + b.id).querySelector('.view'); let x = null;
    if (v && b.type !== 'code') { const r = document.createRange(); r.selectNodeContents(v); try { x = viewSelCopy(r); } catch (e) { x = null; } }
    if (x && x.plain.trim()) pl.push(x.plain);
    else if (b.type === 'box') pl.push((KINDS[b.kind] ? KINDS[b.kind].label : '') + (b.title ? ' (' + pt(b.title) + ')' : '') + ': ' + pt(b.text));
    else if (b.type === 'table') pl.push(rowsOf(b).map(r => r.map(pt).join('\t')).join('\n'));
    else if (b.type === 'code') pl.push(String(b.text || ''));
    else if (b.text) pl.push(pt(b.text));
    if (v) { const c = v.cloneNode(true); c.querySelectorAll('button,.lang,.mks,.cmtinline,.katex-mathml,input,textarea,canvas').forEach(k => k.remove()); hs.push(b.type === 'code' ? '<pre><code>' + esc(b.text || '') + '</code></pre>' : '<div>' + c.innerHTML + '</div>'); }
  }
  const text = pl.join('\n\n');
  state.clip = { text, blocks };
  // the blocks themselves ride along in the formatted copy, so they paste back as blocks anywhere in the notebook (other notes, tabs, after a reload)
  const tag = '<span data-nbblocks="' + encodeURIComponent(JSON.stringify({ v: 1, blocks: blocks.map(b => { const c = clone(b); delete c.comments; return c; }) })) + '"></span>';
  const msg = (cut ? 'Cut ' : 'Copied ') + ids.length + ' block' + (ids.length > 1 ? 's' : '');
  if (H.copyNow(text, tag + hs.join(''))) toast(msg); else H.copyText(text, msg, tag + hs.join(''));
  if (cut) deleteBlocks(ids, 'cut');
}
function pasteCatcher() {
  let pc = document.getElementById('pasteCatcher');
  if (!pc) { pc = document.createElement('div'); pc.id = 'pasteCatcher'; pc.contentEditable = 'true'; pc.tabIndex = -1; pc.setAttribute('aria-hidden', 'true'); pc.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0'; document.body.appendChild(pc);
    pc.addEventListener('blur', () => { pc.textContent = ''; }); pc.addEventListener('input', () => { pc.textContent = ''; }); }
  return pc;
}
// blocks copied in this notebook, from a paste's clipboard (or this page's last copy); null for anything else
function clipBlocks(cd) {
  if (!cd) return null;
  const html = cd.getData('text/html') || ''; const m = html.match(/data-nbblocks="([^"]*)"/);
  if (m) { try { const j = JSON.parse(decodeURIComponent(m[1].replace(/&amp;/g, '&'))); if (j && Array.isArray(j.blocks) && j.blocks.length) return j.blocks; } catch (e) {} }
  const t = cd.getData('text/plain'); if (state.clip && t && RT.clipNorm(t) === RT.clipNorm(state.clip.text)) return state.clip.blocks;
  return null;
}
function pasteBlocks(afterId, list) {
  list = list || (state.clip && state.clip.blocks); if (!list || !list.length) return false;
  let after = afterId || state.order[state.order.length - 1]; const made = [];
  // each block as it was copied (paragraphs are not joined)
  for (const src of list.map(clone)) { const c = clone(src); c.id = uid('b'); c.pos = posAfter(after); delete c.comments; state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('paste', before, made); renderAll(); setSel(made); return true;
}
// ---------------------------------------------------------------- view filter + find & replace
const VIEWS = { all: 'Everything', main: 'Without asides', results: 'Results only', marked: 'Marked only' };
function setView(v) { state.view = v; if (state.editing) H.stopEdit(); renderAll(); $('viewNote').hidden = v === 'all'; $('viewNote').firstElementChild.textContent = 'Showing ' + VIEWS[v].toLowerCase(); }
$('viewNote').addEventListener('click', e => { if (e.target.closest('button')) setView('all'); });
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
function openFind(focusId) {
  // the words you selected become the search (read before the block closes: closing it re-renders and loses the selection)
  let sel = ''; const ae = document.activeElement;
  if (typeof focusId !== 'string') { try { if (ae && ae.setSelectionRange && typeof ae.value === 'string' && ae.selectionEnd > ae.selectionStart && ae.closest('#blocks')) sel = ae.value.slice(ae.selectionStart, ae.selectionEnd); else if (window.getSelection) sel = getSelection().toString(); } catch (e) {} }
  if ($('findbar').hidden || state.editing) state.find.ret = state.editing ? { id: state.editing, caret: state.field && RT.is(state.field) ? state.field.selectionStart : null } : (ae && ae !== document.body && !ae.closest('#findbar') ? { el: ae } : null);
  if (state.editing) H.stopEdit();
  const fb = $('findbar'); fb.hidden = false; fb.classList.toggle('mini', typeof focusId === 'string'); fb.style.marginBottom = -fb.offsetHeight + 'px'; const f = $('findIn'); f.focus({ preventScroll: true }); // over the page: it doesn't push the text down
  if (sel && sel.trim() && sel.length < 60 && !/\n/.test(sel)) { f.value = sel.trim(); } f.select();
  runFind();
  // opened from a search result: start at the match in that block, not the first one in the notes
  if (typeof focusId === 'string') { const i = state.find.hits.findIndex(x => x.id === focusId); if (i >= 0) { state.find.i = i; $('fcount').textContent = (i + 1) + ' of ' + state.find.hits.length; showFindCur(true); } }
}
function closeFind() {
  const ret = state.find.ret; state.find.ret = null; const ae = document.activeElement;
  if (ret && (!ae || ae === document.body || ae.closest('#findbar'))) setTimeout(() => { if (ret.id && state.blocks.has(ret.id) && !state.editing) H.startEdit(ret.id, ret.caret != null ? { caret: ret.caret } : {}); else if (ret.el && ret.el.isConnected) ret.el.focus({ preventScroll: true }); }, 0); // back where you were
  closeFind0();
}
// the words whole again: the next letter is looked for in unbroken text
function unmark() { const P = new Set(); document.querySelectorAll('mark.findhit').forEach(m => { P.add(m.parentNode); m.replaceWith(document.createTextNode(m.textContent)); }); P.forEach(p => p.normalize()); }
const findOpen = new Set(); // details opened to show a match; they shut again with Find, except the one you stopped at
function closeFind0() { const cur = state.find.hits[state.find.i], E = H.Extras, at = cur && E.map.get(cur.id), L = [...findOpen].filter(k => E.st.get(k) && !(at && at.it.id === k)), el = L.length && cur && $('b-' + cur.id), y = el && el.getBoundingClientRect().top; findOpen.clear();
  $('findbar').hidden = true; state.find.q = ''; state.find.hits = []; document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found')); unmark(); if (L.length) { L.forEach(k => E.st.delete(k)); renderAll(); if (el) $('scroll').scrollTop += el.getBoundingClientRect().top - y; } document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur')); }
function fieldsOf(b) { const lab = (v) => v.replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m); const f = [['text', lab(b.text || '')], ['title', lab(b.title || '')]]; if (b.img) f.push(['cap', b.img.cap || '']); if (b.ink) f.push(['inkcap', b.ink.cap || '']); if (b.rows) b.rows.forEach((r, i) => r.forEach((c, j) => f.push(['cell:' + i + ',' + j, c || '']))); return f; }
// the first match at or after what is on the screen, not the first one in the note
function findFrom(hits) { const t = $('scroll').getBoundingClientRect().top + 40, i = hits.findIndex(h => { const e = $('b-' + h.id), x = e && (e.offsetHeight ? e : null); return x && x.getBoundingClientRect().bottom > t; }); return Math.max(0, i); }
function runFind(keep) {
  const q = $('findIn').value; state.find.q = q; const cs = state.find.cs;
  document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found'));
  unmark(); document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur'));
  const hits = [];
  if (q) for (const b of ordered()) for (const [fld, val] of fieldsOf(b)) { const hay = cs ? val : val.toLowerCase(), nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); while (i >= 0) { hits.push({ id: b.id, fld, i }); i = hay.indexOf(nd, i + nd.length); } }
  state.find.hits = hits; if (!keep || state.find.i >= hits.length) state.find.i = hits.length ? findFrom(hits) : -1;
  const ids = new Set(hits.map(h => h.id));
  for (const id of ids) { const el = $('b-' + id); if (!el) continue; el.classList.add('found'); markText(el.querySelector('.view'), q, cs); markFoundMath(el, state.blocks.get(id), hits.filter(h => h.id === id), q); }
  $('fcount').textContent = q ? (hits.length ? (state.find.i + 1) + ' of ' + hits.length : 'No matches') : '';
  showFindCur();
}
// source ranges of the formulas in a text, in reading order (each one is one rendered formula)
function mathSpans(src) { return C.mathRanges(String(src || '')).map(m => [m.a, m.b]); }
// matches inside formulas: highlight the whole formula (the text inside rendered math can't be marked letter by letter)
function markFoundMath(el, b, hits, q) {
  if (!b || !el) return; const view = el.querySelector('.view'); if (!view) return;
  const tops = (root) => root ? [...root.querySelectorAll('.katex')].filter(k => !k.parentElement.closest('.katex')) : [];
  const tag = (k, h) => { k.classList.add('findmath'); h.mel = k; };
  if (b.type === 'math') { const ks = tops(view); hits.forEach(h => { if (ks[0]) tag(ks[0], h); }); return; }
  for (const [fld, root] of [['text', b.type === 'box' ? view.querySelector('.bb') : view], ['title', view.querySelector('.bt')]]) {
    const src = fld === 'text' ? (b.text || '') : (b.title || ''); const hs = hits.filter(h => h.fld === fld); if (!hs.length || !root) continue;
    let ks = tops(root); if (fld === 'text' && b.type === 'box') ks = ks.filter(k => !k.closest('.bh'));
    const sp = mathSpans(src);
    for (const h of hs) { const j = sp.findIndex(([a, e]) => h.i < e && h.i + q.length > a); if (j >= 0 && ks[j]) tag(ks[j], h); }
  }
}
function markText(root, q, cs) {
  if (!root || !q) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex,script,style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) {
    const t = n.nodeValue; const hay = cs ? t : t.toLowerCase(); const nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); if (i < 0) continue;
    const frag = document.createDocumentFragment(); let last = 0;
    while (i >= 0) { frag.appendChild(document.createTextNode(t.slice(last, i))); const m = document.createElement('mark'); m.className = 'findhit'; m.textContent = t.slice(i, i + q.length); frag.appendChild(m); last = i + q.length; i = hay.indexOf(nd, last); }
    frag.appendChild(document.createTextNode(t.slice(last))); n.replaceWith(frag);
  }
}
function showFindCur(open) { // open: a match in shut details opens them (Enter and the arrows, not every letter typed)
  document.querySelectorAll('mark.findhit.cur,.katex.findmath.cur').forEach(m => m.classList.remove('cur'));
  const h = state.find.hits[state.find.i]; if (!h) return;
  const el = $('b-' + h.id); if (!el) return;
  if (el.classList.contains('hidden-by-view')) { setView('all'); return; }
  const x = H.Extras.map.get(h.id); if (x && !H.Extras.isOpen(x.it)) { if (open) { findOpen.add(x.it.id); H.Extras.reveal(h.id); } else { const r = document.querySelector('[data-xf="' + CSS.escape(x.it.id) + '"]'); if (r) showEl(r); } return; } // (opening it draws the page and comes back here)
  if (h.mel && h.mel.isConnected) { h.mel.classList.add('cur'); showEl(h.mel); return; }
  const before = state.find.hits.slice(0, state.find.i).filter(x => x.id === h.id && !x.mel).length;
  const ms = el.querySelectorAll('mark.findhit'); const m = ms[Math.min(before, ms.length - 1)];
  if (m) m.classList.add('cur');
  showEl(m || el);
}
function stepFind(d) { const n = state.find.hits.length; if (!n) return; const x = H.Extras.map.get(state.find.hits[state.find.i].id); if (!x || H.Extras.isOpen(x.it)) state.find.i = (state.find.i + d + n) % n; $('fcount').textContent = (state.find.i + 1) + ' of ' + n; showFindCur(true); }
function replaceIn(b, fld, i, len, rep) {
  // i is where the match is in the text as find sees it — with each @[id] shown as its label ("Theorem 3"): map it back to the stored text
  // (a match inside a label is left alone); the replacement goes in literally ("$x$" stays "$x$")
  const set = (v) => { if ((fld === 'text' || fld === 'title') && v.includes('@[')) { let acc = 0, before = 0, bad = false; v.replace(/@\[([^\]]+)\]/g, (m, id, at) => { const lab = (state.nums[id] || {}).label || m; const a = at + acc; if (a < i + len && a + lab.length > i) bad = true; else if (a + lab.length <= i) before += lab.length - m.length; acc += lab.length - m.length; return m; });
      if (bad) return v; i = i - before; } return v.slice(0, i) + rep + v.slice(i + len); };
  if (fld === 'text' || fld === 'title') b[fld] = set(b[fld] || '');
  else if (fld === 'cap') b.img.cap = set(b.img.cap || '');
  else if (fld === 'inkcap') b.ink.cap = set(b.ink.cap || '');
  else if (fld.startsWith('cell:')) { const [r, c] = fld.slice(5).split(',').map(Number); b.rows[r][c] = set(b.rows[r][c] || ''); }
}
function doReplace(all) {
  const q = state.find.q; if (!q) return; const rep = $('replIn').value;
  const hits = all ? state.find.hits.slice() : [state.find.hits[state.find.i]].filter(Boolean);
  if (!hits.length) return;
  const ids = [...new Set(hits.map(h => h.id))];
  change(all ? 'replace all' : 'replace', ids, () => { for (const h of hits.slice().sort((a, b) => b.i - a.i)) { const b = state.blocks.get(h.id); replaceIn(b, h.fld, h.i, q.length, rep); } ids.forEach(id => Store.saveBlock(state.docId, state.blocks.get(id), 0)); });
  renderAll(); toast(all ? 'Replaced ' + hits.length : 'Replaced 1');
}
$('fClose').onclick = closeFind;
$('findIn').addEventListener('input', () => runFind());
$('findIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); });
$('replIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doReplace(e.metaKey || e.ctrlKey); } if (e.key === 'Escape') closeFind(); });
$('findbar').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('#findIn,#replIn')) closeFind(); }); // Esc on its buttons too
$('fPrev').onclick = () => stepFind(-1); $('fNext').onclick = () => stepFind(1);
$('fCase').onclick = () => { state.find.cs = !state.find.cs; $('fCase').setAttribute('aria-pressed', state.find.cs); runFind(); };
$('fRepl').onclick = () => doReplace(false); $('fReplAll').onclick = () => doReplace(true);

// ---------------------------------------------------------------- tables
function tableAction(b, btn) {
  const a = btn.dataset.tb;
  change('edit table', [b.id], () => {
    let rows = rowsOf(b).map(r => r.slice()); const nc = Math.max(...rows.map(r => r.length));
    if (a === 'addrow') rows.push(Array(nc).fill(''));
    if (a === 'addcol') rows = rows.map(r => r.concat(['']));
    const cur = (state.field && state.field.dataset && state.field.dataset.cell || '').split(',').map(Number); const ri = btn.dataset.i != null ? +btn.dataset.i : cur[0], cj = btn.dataset.j != null ? +btn.dataset.j : cur[1];
    if (a === 'delrow' && rows.length > 1 && ri >= 0) rows.splice(ri, 1);
    if (a === 'delcol' && nc > 1 && cj >= 0) rows = rows.map(r => { r.splice(cj, 1); return r; });
    b.rows = rows; delete b.text; Store.saveBlock(state.docId, b, 0);
  });
  const at = (state.field && state.field.dataset.cell || '0,0').split(',').map(Number), el = $('b-' + b.id); el.querySelector('.slot').innerHTML = ''; renderBlock(b); // the caret stays in the table
  if (state.editing === b.id) { const R = rowsOf(b).length - 1, C = Math.max(...rowsOf(b).map(r => r.length)) - 1; H.focusField(b.id, { field: a === 'addcol' ? '0,' + C : (a === 'addrow' ? R : Math.min(at[0], R)) + ',' + Math.min(at[1], C) }); }
}

// Markdown rows: "a | b |" and Enter in a cell of an empty row fills that row; copied rows (or spreadsheet cells) make a table
document.addEventListener('keydown', e => {
  const cell = e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.isComposing && !document.querySelector('.pop.ac') && e.target.closest && e.target.closest('#blocks [data-cell$=",0"]'), t = cell && String(cell.value || '').replace(/[\u200b\uFEFF]/g, '').trim(); if (!t || !/\|$/.test(t)) return;
  const b = state.blocks.get(cell.closest('.blk').dataset.id), i = +cell.dataset.cell.split(',')[0], rows = rowsOf(b).map(r => r.slice()); if (rows[i].slice(1).some(c => String(c).trim())) return;
  e.preventDefault(); e.stopPropagation(); const r = parseTable(t.startsWith('|') ? t : '| ' + t)[0], to = r ? i + 1 : i; rows[i] = r || ['']; if (!rows[to]) rows.push(['']); const n = Math.max(...rows.map(x => x.length)); rows.forEach(x => { while (x.length < n) x.push(''); });
  change('edit table', [b.id], () => { b.rows = rows; delete b.text; Store.saveBlock(state.docId, b, 0); }); $('b-' + b.id).querySelector('.slot').innerHTML = ''; renderBlock(b); H.focusField(b.id, { field: to + ',0' });
}, true);
// cells copied from a spreadsheet: lines that all hold the same number of tabs → rows, or null
function tabRows(t) { const l = String(t || '').replace(/\r/g, '').replace(/\n+$/, '').split('\n'), n = l[0].split('\t').length; return n > 1 && l.every(x => x.split('\t').length === n) && !l.every(x => x[0] === '\t') ? l.map(x => x.split('\t').map(c => c.trim())) : null; }
window.addEventListener('paste', e => { // …into a table: from that cell on
  const cd = e.clipboardData, cell = cd && e.target.closest && e.target.closest('#blocks [data-cell]'), b = cell && state.blocks.get(state.editing); if (!b || !b.id || RT.clipMarkup(cd) != null || RT.isBlockClip(cd)) return; const add = tabRows(cd.getData('text/plain')); if (!add) return;
  e.preventDefault(); e.stopImmediatePropagation(); const [i, j] = cell.dataset.cell.split(',').map(Number), rows = rowsOf(b).map(r => r.slice()), n = Math.max(j + add[0].length, ...rows.map(r => r.length)); while (rows.length < i + add.length) rows.push([]);
  rows.forEach(r => { while (r.length < n) r.push(''); }); add.forEach((r, k) => r.forEach((c, q) => { rows[i + k][j + q] = c; }));
  change('paste', [b.id], () => { b.rows = rows; delete b.text; Store.saveBlock(state.docId, b, 0); }); $('b-' + b.id).querySelector('.slot').innerHTML = ''; renderBlock(b); H.focusField(b.id, { field: (i + add.length - 1) + ',' + (j + add[0].length - 1) });
}, true);
window.addEventListener('paste', e => {
  const cd = e.clipboardData, rt = e.target.closest && e.target.closest('#blocks .rt[data-field="text"]'), b = rt && state.blocks.get(state.editing); if (!cd || !b || !/^(p|box)$/.test(b.type) || RT.clipMarkup(cd) != null || RT.isBlockClip(cd)) return;
  const l = (cd.getData('text/plain') || '').split('\n').filter(x => x.trim()); if (l.length < 2) return; const rows = l.every(x => /^\s*\|.*\|\s*$/.test(x)) ? parseTable(l.join('\n')) : tabRows(cd.getData('text/plain')); if (!rows) return; const n = Math.max(...rows.map(r => r.length)); if (!rows.length) return; rows.forEach(r => { while (r.length < n) r.push(''); });
  e.preventDefault(); e.stopImmediatePropagation(); const empty = b.type === 'p' && !String(rt.value || '').trim(); H.stopEdit(); if (!empty) { insertAfter(b.id, 'table', { rows }); return; }
  change('paste', [b.id], () => { b.type = 'table'; b.rows = rows; b.text = ''; Store.saveBlock(state.docId, b, 0); }); $('b-' + b.id).querySelector('.slot').innerHTML = ''; renderAll(); H.startEdit(b.id, { field: '0,0' });
}, true);

// ---------------------------------------------------------------- images
$('fileIn').addEventListener('change', async () => {
  const file = $('fileIn').files[0]; $('fileIn').value = '';
  const id = state.imgTarget; state.imgTarget = null;
  if (!file || !id) return;
  await putImage(id, file, true);
});
// big phone photos are scaled to 2000px and saved as JPEG (≈0.3–0.6 MB instead of 3–5 MB) so storage lasts
async function normalizeImage(file) {
  let bmp = null; try { bmp = await createImageBitmap(file); } catch (e) { return file; }
  const M = Math.max(bmp.width, bmp.height); const big = M > 2000;
  if (!big && (file.type === 'image/png' || file.type === 'image/jpeg') && file.size < 1500000) return file;
  const k = big ? 2000 / M : 1; const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const photo = file.type === 'image/jpeg' || file.type === 'image/heic' || file.size > 1500000;
  return await new Promise(r => c.toBlob(r, photo ? 'image/jpeg' : 'image/png', 0.85));
}
async function storeImage(blob, inline) {
  if (Store.assets && !inline) { const r = await Store.assets.upload(blob, { type: blob.type || 'image/png' }); return { asset: r.id }; }
  const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  return { data };
}
async function putImage(id, file, edit) {
  let b = state.blocks.get(id); if (!b) return;
  const before = snap([id]); const had = !!(b.img && (b.img.asset || b.img.data));
  b.img = Object.assign({ w: 75 }, b.img, { uploading: true }); renderAll();
  try {
    const blob = await normalizeImage(file);
    let stored; try { stored = await storeImage(blob); } catch (e) { if (!Store.assets || !blob || blob.size > 350000) throw e; stored = await storeImage(blob, true); } // upload failed: a small picture is kept inside the note instead
    b = state.blocks.get(id) || b; // (the block may have been refreshed from storage while uploading)
    b.img = Object.assign({}, b.img, stored, { orig: stored.asset || null, origData: stored.data || null, crop: null, uploading: false });
    if (b.img.origData && b.img.origData.length > 1500000) b.img.origData = null;
    Store.saveBlock(state.docId, b, 0); record('add image', before, [id]);
  } catch (e) {
    b = state.blocks.get(id) || b; b.img = Object.assign({}, b.img, { uploading: false });
    const why = e && (e.code === 'not_granted' || e.code === 'permission_denied') ? 'saving pictures isn’t allowed here' : e && (e.code === 'quota_exceeded' || e.code === 'too_large' || e.code === 'invalid_argument') ? 'it’s too large to save' : !navigator.onLine || (e && (e.name === 'TypeError' || e.code === 'unavailable' || e.code === 'network')) ? 'you seem to be offline' : 'something went wrong while saving it';
    toast('Couldn’t add the picture — ' + why + '. Try again in a moment.');
    if (!had && state.blocks.has(id) && !(b.img.asset || b.img.data) && !(b.img.cap || '').trim()) { // don't leave an empty "No image yet" block behind
      if (state.editing === id) { state.editing = null; state.field = null; state.editBefore = null; }
      state.blocks.delete(id); Store.deleteBlock(state.docId, id); state.undo = state.undo.filter(u => !(u.after && id in u.after && u.before && u.before[id] == null && Object.keys(u.after).length === 1));
      sortOrder(); renderAll(); return;
    }
  }
  const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
  renderAll();
  if (edit) H.startEdit(id, { field: 'cap' });
}
document.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (e.target.closest && e.target.closest('.rpanel')) return;
  const f = e.dataTransfer && [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (!f || !state.docId) return;
  e.preventDefault(); const blk = e.target.closest && e.target.closest('.blk');
  const b = insertAfter(blk ? blk.dataset.id : state.order[state.order.length - 1], 'image', { img: { w: 75 } }, false); putImage(b.id, f);
});
function openCrop(id) {
  if (state.editing) H.stopEdit(); // (the crop is one step)
  const b = state.blocks.get(id); if (!b || !b.img) return;
  const src = b.img.orig ? BLOB(b.img.orig) : (b.img.origData || b.img.data);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = '<div class="mbox"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>Crop image</b><span class="hint">Drag across the part you want to keep.</span></div><div class="cropwrap"><img alt="Image to crop"><div class="cropsel" hidden></div></div><div style="display:flex;gap:6px;margin-top:10px;justify-content:flex-end"><button class="btn" data-x="reset">Use whole image</button><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="apply" disabled>Crop</button></div></div>';
  document.body.appendChild(m);
  const img = m.querySelector('img'), sel = m.querySelector('.cropsel'), wrap = m.querySelector('.cropwrap'); img.src = src;
  let st = null, rect = null;
  const place = () => { if (!rect) return; sel.hidden = false; Object.assign(sel.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }); m.querySelector('[data-x="apply"]').disabled = rect.w < 6 || rect.h < 6; };
  if (b.img.crop) img.onload = () => { const k = img.clientWidth / img.naturalWidth; const c = b.img.crop; rect = { x: c[0] * k, y: c[1] * k, w: c[2] * k, h: c[3] * k }; place(); };
  const pt = (e) => { const r = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) }; };
  wrap.addEventListener('pointerdown', e => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); st = pt(e); rect = { x: st.x, y: st.y, w: 0, h: 0 }; place(); });
  wrap.addEventListener('pointermove', e => { if (!st) return; const p = pt(e); rect = { x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) }; place(); });
  wrap.addEventListener('pointerup', () => { st = null; });
  m.addEventListener('click', async e => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'cancel') { m.remove(); return; }
    const before = snap([id]);
    if (x.dataset.x === 'reset') { b.img = Object.assign({}, b.img, { asset: b.img.orig || b.img.asset, data: b.img.origData || b.img.data, crop: null, w: Math.min(100, Math.round(b.img.w0 || b.img.w || 100)) }); Store.saveBlock(state.docId, b, 0); record('uncrop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll(); return; }
    x.disabled = true; x.textContent = 'Cropping…';
    try {
      const k = img.naturalWidth / img.clientWidth; const cr = [rect.x * k, rect.y * k, rect.w * k, rect.h * k].map(Math.round);
      const cv = document.createElement('canvas'); cv.width = cr[2]; cv.height = cr[3]; cv.getContext('2d').drawImage(img, cr[0], cr[1], cr[2], cr[3], 0, 0, cr[2], cr[3]);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const stored = await storeImage(blob);
      const was = b.img.crop, w1 = b.img.w || 100, wide = (w, c) => Math.min(100, Math.max(20, Math.round(w * c[2] / img.naturalWidth))), w0 = !was ? w1 : b.img.w0 && wide(b.img.w0, was) === w1 ? b.img.w0 : w1 * img.naturalWidth / was[2]; // what is kept stays the size it was (w0: the whole picture at that size)
      b.img = Object.assign({}, b.img, { asset: stored.asset || null, data: stored.data || null, crop: cr, w0, w: wide(w0, cr) });
      if (!b.img.orig && !b.img.origData) b.img.origData = src.startsWith('data:') ? src : null;
      Store.saveBlock(state.docId, b, 0); record('crop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll();
    } catch (err) { x.disabled = false; x.textContent = 'Crop'; toast('Couldn’t crop this image'); }
  });
}

// several selected blocks → one Problem / Solution / Proof / … box (e.g. after pasting a problem statement)
function combineBlocks(ids, kind) {
  const list = state.order.filter(x => ids.includes(x)).map(id => state.blocks.get(id)).filter(Boolean); if (!list.length) return;
  const parts = list.map(b => b.type === 'math' ? '$ ' + (String(b.text || '').includes('\n') ? '\\begin{aligned}' + String(b.text).split('\n').map(r => r.includes('&') ? r : '&' + r).join(' \\\\ ') + '\\end{aligned}' : b.text) + ' $' : /^h\d$/.test(b.type) ? '*' + (b.text || '') + '*' : b.type === 'box' ? (b.title && list.length > 1 ? '_' + b.title + '._ ' : '') + (b.text || '') : b.type === 'table' ? rowsOf(b).map(r => r.join(' | ')).join('\n') : (b.text || '')).filter(x => String(x).trim());
  const first = list[0]; const rest = list.slice(1).map(b => b.id);
  const title = list.length === 1 && first.type === 'box' ? first.title : (/^h\d$/.test(first.type) && list.length > 1 ? '' : '');
  change('combine into ' + KINDS[kind].label.toLowerCase(), list.map(b => b.id), () => {
    first.type = 'box'; first.kind = kind; first.text = parts.join('\n\n'); if (title) first.title = title; else if (/^h\d$/.test(list[0].type)) delete first.title; first.updated = now(); Store.saveBlock(state.docId, first, 0);
    for (const id of rest) { const b = state.blocks.get(id); if (b && b.comments && b.comments.length) { first.comments = (first.comments || []).concat(b.comments); } state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
    const el = $('b-' + first.id); if (el) el.querySelector('.slot').innerHTML = '';
  });
  sortOrder(); clearSel(); renderAll(); setSel([first.id]); toast('Combined into one ' + KINDS[kind].label, 'Undo', undo);
}

// what app.js may use of this file
return {
  newBlock, posAfter, insertAfter, dropBlock, deleteBlocks, moveBlocks, convertBlocks, canBeComment, fromColor, fromName, blocksToComments, commentToBlock,
  duplicateBlocks, setSel, clearSel, selIds, renderSelbar, copyBlocks, pasteCatcher, clipBlocks, pasteBlocks, VIEWS, setView, openFind, closeFind, runFind, stepFind, tableAction,
  normalizeImage, storeImage, putImage, openCrop, combineBlocks
};
};
