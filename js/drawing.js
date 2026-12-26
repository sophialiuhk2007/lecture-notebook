/* Drawing: pen, highlighter, shapes, arrows and text boxes, wherever you draw. The drawing engine, drawings inside a note, handwritten notes (pages,
   their toolbar, zoom and full page, turning them into typed notes), scratch paper, and comments on an area of a drawing.
   app.js calls NBDrawing(host) once. All it uses of the notebook is listed first; app.js reaches only what is returned at the end:
     Ink      the engine: shows, edits and exports a drawing     Scratch  the scratch paper in the right panel     PZ  zoom of handwritten pages
     isInkDoc, addPage, renderPage, inkDocBar, convertInkDoc     handwritten notes     markRegions, regionImages  comments on an area
   Strokes are kept by js/saving.js. The geometry of rubbing out, crossing out and shapes is in js/inkshape.js, where the
   strokes are in js/inkindex.js, and how a pen line looks in js/inkline.js.
   With a key, tldraw draws, selects and moves on the page (js/tlpage.js); the rest, and what is saved, stays here.
   Tests: tests/ink.test.js, tests/modules.test.js. */
window.NBDrawing = function (NBH) {
'use strict';
const $ = (id) => document.getElementById(id);
// small helpers
const { esc, now, uid, plainData, BLOB, clone, lsGet, lsSet } = NBH, Geo = window.NBInkShape;
// the open note, undo
const InkLine = window.NBInkLine, TL = window.NBTlPage, picSrc = id => /^data:image\//.test(id) ? id : BLOB(id); // (a small picture may be kept inside the note)
const { state, snap: snap0, record, change, undo, redo } = NBH;
// saving
const { Store } = NBH;
// messages, menus and dialogs
const { toast, closePops, openMenu, modal } = NBH;
// the open note: text as shown, numbering
const { ordered, sortOrder, plain, textHtml } = NBH;
// math
const { RT } = NBH;
// notes and blocks
const { renderBlock, NBSTATS, renderAll, stopEdit, newBlock, posAfter, clearSel, selIds, openDoc, renderSide, docLinkHtml } = NBH;
// notes and blocks, made later, so read when needed: NBH.TZ
// comments and references
const { cmtDrafts, freshCmts, setCmtsHidden, layoutCmts, jumpTo, refreshCmtCards } = NBH;
// comments and references, made later, so read when needed: NBH.Panel
// Claude
const { parseJSONReply, normClaude, inkFromDiagram, normBlocks, insertBlocksAfter, inkMode, setInkMode, cvErr, prevBlocksText, inkTranscribeRules, inkFixCount, photoAI,
  getSample, aiModelPref, aiModelOpts, aiModelPicker, aiModelRead } = NBH;
// Claude, made later, so read when needed: NBH.BLOCK_SCHEMA, NBH.DIAGRAM_SCHEMA, NBH.INK_MODES, NBH.SAMPLE_STOP, NBH.cap1, NBH.INK_KINDS
// PDFs and the right panel
const { pickPrintout, normalizeImage, storeImage } = NBH;
// export, made later, so read when needed: NBH.parseRange, NBH.exportInkPdf

// an undo snapshot: the selected strokes may be changed right after it, so remember how they were (Ink.settle finds what changed)
const snap = (ids) => { for (const id of ids) Ink.loosen(id); return snap0(ids); };
const INK_CHUNK = 500; // strokes per stored chunk (~65 KB, well under the 256 KB document limit)
function strokeHash(st) { const z = st.z; if (z !== undefined && st._hz === z) return st._h; const t = z !== undefined ? z : JSON.stringify(st.p || ''); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; if (z !== undefined) { st._hz = z; st._h = h; } return h; }
function chunkSig(part) { let h = part.length; for (const st of part) { h = (h * 31 + strokeHash(st)) | 0; const m = (st.t || '') + (st.c || '') + (st.w || '') + (st.q || '') + (st.fill || ''); for (let i = 0; i < m.length; i++) h = (h * 31 + m.charCodeAt(i)) | 0; } return h; }
// handwriting is recorded as small deltas (strokes added / erased), never as copies of a page holding thousands of strokes
function recordInk(label, id, op) { if (typeof Ink !== 'undefined' && Ink.ext && Ink.ext[id]) return; state.undo.push(Object.assign({ label, doc: state.docId, ink: id }, op)); if (state.undo.length > 200) state.undo.shift(); state.redo = []; }
function findStroke(arr, s) { let i = arr.indexOf(s); if (i < 0) i = arr.findIndex(x => x.z === s.z && x.c === s.c && x.w === s.w && x.t === s.t); return i; }
function applyInkOp(e, dir) {
  const t0 = performance.now(); try { applyInkOp0(e, dir); } finally { if (typeof NBSTATS !== 'undefined') NBSTATS.op = performance.now() - t0; }
}
const goneShapes = (was, now) => was === now ? [] : was.filter(s => !now.some(t => t.id === s.id)).map(s => Ink.bboxOf(s, { shapes: was }));
function applyInkOp0(e, dir) {
  const b = state.blocks.get(e.ink); if (!b || !b.ink) return; const S = Ink.data(b).strokes, x = Ink.ix(b.ink);
  const out = (s) => { if (x.remove(s) < 0) { const i = findStroke(S, s); if (i >= 0) x.remove(S[i]); } };
  if (e.add) { if (dir < 0) e.add.forEach(out); else { let at = Math.min(e.at, S.length); for (const s of e.add) x.insert(at++, s); } }
  if (e.rm) { if (dir < 0) x.insertAll(e.rm); else { const l = e.rm.map(r => r[1]); if (l.every(s => x.at(s) >= 0)) x.removeAll(l); else l.forEach(out); } }
  const was = b.ink.shapes; if (e.sh) b.ink.shapes = JSON.parse(e.sh[dir < 0 ? 0 : 1]);
  if (e.cm) { backCmts(b, e.cm); e.cm = null; } else e.cm = dropCmts(b, (dir < 0 ? e.add || [] : (e.rm || []).map(r => r[1])).map(s => Ink.boxOfStroke(s)).concat(goneShapes(was, b.ink.shapes)));
  Store.saveBlock(state.docId, b, 600);
  const c = Ink.ctl[e.ink]; if (c && c.box && c.box.isConnected) { const all = e.sh || c.sel.size; c.sel.clear(); if (all) c.repaint(); else c.repaintPart(); Ink.syncBars(); } else { sortOrder(); renderAll(); }
}
function inkEditing() { const eb = state.editing && state.blocks.get(state.editing); return !!(eb && eb.type === 'ink'); }
function repaintInk() { for (const c of Object.values(Ink.ctl)) { if (!document.body.contains(c.box)) { delete Ink.ctl[c.id]; continue; } c.sel.clear(); c.repaint(); } Ink.syncBars(); }

// ---------------------------------------------------------------- comments on an area of a drawing / printout page
function onInkRegion(bid, r, more, about) {
  inkDropEmptyCmt(); const b = state.blocks.get(bid); if (!b) return;
  const c = { id: uid('c'), quote: '', region: r, text: '', who: 'me', created: now() };
  if (more && more.length) c.more = more.map(x => ({ b: x.b, region: x.region })); // the rest of the box, on the following page(s)
  else if (b.ink && !b.ink.img) keepAbout(c, about || aboutOf(c, b.ink));
  freshCmts.add(c.id); b.comments = (b.comments || []).concat([c]); // (not saved until something is written in it)
  state.editingCmt = c.id; state.activeCmt = c.id; state.cmtBorn = performance.now();
  refreshCmtCards(b);
}
const inArea = (r, q) => q.x + q.w / 2 >= r.x && q.x + q.w / 2 <= r.x + r.w && q.y + q.h / 2 >= r.y && q.y + q.h / 2 <= r.y + r.h; // an area holds what has its middle in it
// what an area comment is about: the strokes and shapes in its area when it was made. c.of keeps their keys (a shape's id, a stroke's
// fingerprint), so that ink written there later is not part of it. A comment from before this has no c.of: all that is in its area counts
const inkKey = (s) => s.id || (strokeHash(s) >>> 0).toString(36) + '.' + (s.z || '').length;
const keepAbout = (c, items) => { if (items.length && items.length <= 3000) c.of = items.map(inkKey); else delete c.of; };
function aboutOf(c, ink) {
  const r = c.region, of = c.of && new Set(c.of), near = Ink.ix(ink).query(r.x, r.y, r.x + r.w, r.y + r.h);
  return of ? ink.shapes.filter(s => of.has(s.id)).concat(near.filter(s => of.has(inkKey(s)))) : ink.shapes.filter(s => inArea(r, Ink.bboxOf(s, ink))).concat(near.filter(s => inArea(r, s._ib)));
}
function boxOfAll(items, ink) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const s of items) { const b = Ink.bboxOf(s, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); } return [x0, y0, x1, y1]; }
// what an area comment was about is gone (boxes: the ink just taken away): the comment goes with it → [[place, comment]] for undo
function dropCmts(b, boxes) {
  const ink = b.ink, mid = inArea; if (!(b.comments || []).some(c => c.region) || ink.img) return null;
  const left = (k, r) => !!k && (k.img || (k.shapes || []).some(s => mid(r, Ink.bboxOf(s, k))) || Ink.ix(k).query(r.x, r.y, r.x + r.w, r.y + r.h).some(s => mid(r, s._ib)));
  const out = []; b.comments.forEach((c, i) => { if (c.region && boxes.some(q => mid(c.region, q)) && !(c.of ? aboutOf(c, ink).length : left(ink, c.region)) && !(c.more || []).some(m => { const o = state.blocks.get(m.b); return left(o && o.ink, m.region); })) out.push([i, c]); });
  if (!out.length) return null; const ids = new Set(out.map(o => o[1].id)); b.comments = b.comments.filter(c => !ids.has(c.id)); if (ids.has(state.editingCmt)) state.editingCmt = null; if (ids.has(state.activeCmt)) state.activeCmt = null; refreshCmtCards(b); return out;
}
function backCmts(b, l) { b.comments = (b.comments || []).slice(); for (const [i, c] of l) if (!b.comments.some(x => x.id === c.id)) b.comments.splice(Math.min(i, b.comments.length), 0, c); refreshCmtCards(b); }
const CBK_SVG = '<svg viewBox="0 0 16 16" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M3.600 2.800h8.800a1.600 1.600 0 0 1 1.600 1.600v5a1.600 1.600 0 0 1-1.600 1.600H8.200L5 13.600V11H3.600A1.600 1.600 0 0 1 2 9.400v-5a1.600 1.600 0 0 1 1.600-1.600z"/></svg>';
function markRegions(el, b) {
  if (!el || !b || !b.ink) return;
  const box = el.querySelector('.drawbox'); if (!box) return;
  box.querySelectorAll('.cbox').forEach(x => x.remove());
  document.querySelectorAll('.drawbox .cbox[data-cb="' + b.id + '"]').forEach(x => x.remove()); // this page's comments that run on over later pages
  const put = (bx, ink, c, r, owner, cls) => {
    const W = ink.w || 1000, H = ink.h || 420;
    const d = document.createElement('div'); d.className = 'cmta cbox' + (c.who === 'claude' ? ' cai' : '') + (c.resolved ? ' res' : '') + (state.activeCmt === c.id ? ' sel' : '') + (cls || '');
    d.dataset.cid = c.id; d.dataset.cb = owner;
    d.style.left = (r.x / W * 100) + '%'; d.style.top = (r.y / H * 100) + '%'; d.style.width = (r.w / W * 100) + '%'; d.style.height = (r.h / H * 100) + '%';
    if (!/ cont/.test(cls || '')) { const k = document.createElement('button'); k.type = 'button'; k.className = 'cbk'; k.title = 'Open this comment'; k.setAttribute('aria-label', 'Open this comment'); k.innerHTML = CBK_SVG; d.appendChild(k); } // opens it with any tool in hand
    bx.appendChild(d);
  };
  const shown = c => c.region && !(c.resolved && !state.showResolved);
  const pgs = ordered().filter(p => p.type === 'page').map(p => p.id);
  const chain = (owner, more) => { const out = []; let i = pgs.indexOf(owner); for (const m of more || []) { const j = pgs.indexOf(m.b); if (i < 0 || j !== i + 1) break; out.push(m); i = j; } return out; };
  for (const c of b.comments || []) {
    if (!shown(c)) continue; const more = chain(b.id, c.more);
    put(box, b.ink, c, c.region, b.id, more.length ? ' cnext' : '');
    more.forEach((m, i) => { const ob = state.blocks.get(m.b), oe = $('b-' + m.b), obox = oe && oe.querySelector('.drawbox'); if (ob && ob.ink && obox) put(obox, ob.ink, c, m.region, b.id, ' cont' + (i < more.length - 1 ? ' cnext' : '')); });
  }
  // boxes started on an earlier page that run on onto this one
  if (b.type === 'page') for (const p of ordered()) { if (p === b || p.type !== 'page' || !p.comments) continue;
    for (const c of p.comments) if (shown(c) && c.more) { const more = chain(p.id, c.more); more.forEach((m, i) => { if (m.b === b.id) put(box, b.ink, c, m.region, p.id, ' cont' + (i < more.length - 1 ? ' cnext' : '')); }); } }
}
// area comments on handwritten pages: the box you drag can cross page breaks (split into one piece per page it covers)
function inkRegionParts(ctl, m, e) {
  const b = state.blocks.get(ctl.id); if (!b || !b.ink || !ctl.box.isConnected) return null;
  const r0 = ctl.box.getBoundingClientRect(); const k = r0.width / (b.ink.w || 1000); if (!k) return null;
  const ax = r0.left + m[0] * k, ay = r0.top + m[1] * k, bx = e && e.clientX != null ? e.clientX : r0.left + m[2] * k, by = e && e.clientY != null ? e.clientY : r0.top + m[3] * k;
  const L = Math.min(ax, bx), R = Math.max(ax, bx), T = Math.min(ay, by), B = Math.max(ay, by); const out = [];
  for (const p of ordered()) {
    if (p.type !== 'page' || !p.ink) continue; const pe = $('b-' + p.id), db = pe && pe.querySelector('.drawbox'); if (!db) continue;
    const q = db.getBoundingClientRect(); if (q.bottom <= T || q.top >= B || !q.width) continue;
    const kk = q.width / (p.ink.w || 1000), W = p.ink.w || 1000, H = p.ink.h || 1100;
    const x0 = Math.max(0, (L - q.left) / kk), x1 = Math.min(W, (R - q.left) / kk), y0 = Math.max(0, (T - q.top) / kk), y1 = Math.min(H, (B - q.top) / kk);
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    out.push({ b: p.id, region: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } });
  }
  return out;
}
// while dragging an area comment past the page edge: show the whole box, and scroll the pages along when you reach the bottom/top
function inkRegionLive(ctl, e) {
  let ov = document.getElementById('cboxlive');
  if (!ctl) { if (ov) ov.remove(); clearInterval(inkRegionLive.t); inkRegionLive.t = 0; return; }
  const b = state.blocks.get(ctl.id), m = ctl.marquee; if (!b || !b.ink || !m) return;
  const r0 = ctl.box.getBoundingClientRect(); const k = r0.width / (b.ink.w || 1000);
  const ax = r0.left + m[0] * k, ay = r0.top + m[1] * k; const out = e.clientY > r0.bottom || e.clientY < r0.top;
  if (!out) { if (ov) ov.hidden = true; } else {
    if (!ov) { ov = document.createElement('div'); ov.id = 'cboxlive'; document.body.appendChild(ov); } ov.hidden = false;
    Object.assign(ov.style, { left: Math.min(ax, e.clientX) + 'px', top: Math.min(ay, e.clientY) + 'px', width: Math.abs(e.clientX - ax) + 'px', height: Math.abs(e.clientY - ay) + 'px' });
  }
  const sc = $('scroll'), sr = sc.getBoundingClientRect(); const v = e.clientY > Math.min(sr.bottom, window.innerHeight) - 36 ? 14 : e.clientY < sr.top + 36 ? -14 : 0;
  clearInterval(inkRegionLive.t); inkRegionLive.t = 0;
  if (v) { const last = { clientX: e.clientX, clientY: e.clientY }; inkRegionLive.t = setInterval(() => { if (!ctl.marquee) { clearInterval(inkRegionLive.t); return; } const t0 = sc.scrollTop; sc.scrollTop += v; if (sc.scrollTop === t0) return; const p = ctl.box.getBoundingClientRect(); ctl.marquee[2] = (last.clientX - p.left) / k; ctl.marquee[3] = (last.clientY - p.top) / k; ctl.repaintSoon(); inkRegionLive(ctl, last); }, 30); }
}
// what Claude sees for an area comment: that part of the page, with your ink on it
async function regionImages(b, r) {
  try {
    const full = await Ink.png(Ink.data(b), 2); const bmp = await createImageBitmap(full);
    const k = bmp.width / (b.ink.w || 1000); const pad = 12;
    // zoomed crop for detail
    const x = Math.max(0, (r.x - pad) * k), y = Math.max(0, (r.y - pad) * k), w = Math.min(bmp.width - x, (r.w + 2 * pad) * k), h = Math.min(bmp.height - y, (r.h + 2 * pad) * k);
    const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h); cv.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, cv.width, cv.height);
    const crop = await new Promise(res => cv.toBlob(res, 'image/png'));
    // whole page, smaller, with the boxed area outlined in red
    const S = Math.min(1, 1100 / bmp.width); const pv = document.createElement('canvas'); pv.width = Math.round(bmp.width * S); pv.height = Math.round(bmp.height * S);
    const ctx = pv.getContext('2d'); ctx.drawImage(bmp, 0, 0, pv.width, pv.height);
    const q = k * S; ctx.strokeStyle = '#e0261b'; ctx.lineWidth = Math.max(3, 4 * S * 2); ctx.strokeRect(r.x * q - 4, r.y * q - 4, r.w * q + 8, r.h * q + 8);
    const page = await new Promise(res => pv.toBlob(res, 'image/jpeg', 0.85));
    return { page, crop };
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- shape library (Google-Drawings-like). Each shape: outline + optional detail
// paths, built only from M/L/C/Z so the same path draws in SVG, on canvas, and converts to TikZ.
const KAP = 0.5523;
const fx = (n) => Math.round(n * 10) / 10;
function P(pts, close) { return pts.map((p, i) => (i ? 'L' : 'M') + fx(p[0]) + ' ' + fx(p[1])).join(' ') + (close === false ? '' : ' Z'); }
function ellArc(cx, cy, rx, ry, from, to) { // quarter-arc steps between angles (multiples of 90°), as cubic curves; returns segments without the initial M
  let out = ''; const step = (to > from ? 1 : -1) * Math.PI / 2;
  for (let a = from; Math.abs(a - to) > 1e-6; a += step) {
    const b = a + step; const k = KAP * (step > 0 ? 1 : -1);
    const p0 = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)], p3 = [cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
    const c1 = [p0[0] - k * rx * Math.sin(a), p0[1] + k * ry * Math.cos(a)], c2 = [p3[0] + k * rx * Math.sin(b), p3[1] - k * ry * Math.cos(b)];
    out += ' C' + fx(c1[0]) + ' ' + fx(c1[1]) + ' ' + fx(c2[0]) + ' ' + fx(c2[1]) + ' ' + fx(p3[0]) + ' ' + fx(p3[1]);
  }
  return out;
}
function ellipseD(cx, cy, rx, ry) { return 'M' + fx(cx + rx) + ' ' + fx(cy) + ellArc(cx, cy, rx, ry, 0, 2 * Math.PI) + ' Z'; }
function regPoly(x, y, w, h, n, rot) { const pts = []; for (let i = 0; i < n; i++) { const a = rot + i * 2 * Math.PI / n; pts.push([Math.cos(a), Math.sin(a)]); } const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return pts.map(p => [x + (p[0] - x0) / (x1 - x0) * w, y + (p[1] - y0) / (y1 - y0) * h]); }
function roundRectD(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); if (!r) return P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); return 'M' + fx(x + r) + ' ' + fx(y) + ' L' + fx(x + w - r) + ' ' + fx(y) + ellArc(x + w - r, y + r, r, r, -Math.PI / 2, 0) + ' L' + fx(x + w) + ' ' + fx(y + h - r) + ellArc(x + w - r, y + h - r, r, r, 0, Math.PI / 2) + ' L' + fx(x + r) + ' ' + fx(y + h) + ellArc(x + r, y + h - r, r, r, Math.PI / 2, Math.PI) + ' L' + fx(x) + ' ' + fx(y + r) + ellArc(x + r, y + r, r, r, Math.PI, 1.5 * Math.PI) + ' Z'; }
// [label, category, (x,y,w,h) => [outline, ...details] | {d:[...], open, text:[x,y,w,h] fractions}, default size]
const SHP = {
  rect: ['Rectangle', 'Shapes', (x, y, w, h) => [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])], [180, 80]],
  rrect: ['Rounded rectangle', 'Shapes', (x, y, w, h) => [roundRectD(x, y, w, h, Math.min(w, h) * 0.2)], [180, 80]],
  ellipse: ['Oval', 'Shapes', (x, y, w, h) => [ellipseD(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2))], [150, 90]],
  triangle: ['Triangle', 'Shapes', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h], [x, y + h]])], text: [0.2, 0.4, 0.6, 0.6] }), [140, 120]],
  rtriangle: ['Right triangle', 'Shapes', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y + h], [x, y + h]])], text: [0.05, 0.45, 0.55, 0.55] }), [140, 120]],
  parallelogram: ['Parallelogram', 'Shapes', (x, y, w, h) => { const s = Math.min(w * 0.25, h * 0.6); return [P([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]])]; }, [180, 80]],
  trapezoid: ['Trapezoid', 'Shapes', (x, y, w, h) => { const s = Math.min(w * 0.22, h * 0.6); return [P([[x + s, y], [x + w - s, y], [x + w, y + h], [x, y + h]])]; }, [180, 90]],
  diamond: ['Diamond', 'Shapes', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])], text: [0.2, 0.2, 0.6, 0.6] }), [170, 110]],
  pentagon: ['Pentagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 5, -Math.PI / 2))], [130, 120]],
  hexagon: ['Hexagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 6, 0))], [150, 120]],
  octagon: ['Octagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 8, Math.PI / 8))], [130, 130]],
  star: ['Star', 'Shapes', (x, y, w, h) => { const o = regPoly(0, 0, 1, 1, 5, -Math.PI / 2); const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? 0.4 : 1; pts.push([Math.cos(a) * r, Math.sin(a) * r]); } const ys = pts.map(p => p[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys); return { d: [P(pts.map(p => [x + (p[0] + 1) / 2 * w, y + (p[1] - y0) / (y1 - y0) * h]))], text: [0.3, 0.35, 0.4, 0.4] }; }, [130, 125]],
  plus: ['Cross', 'Shapes', (x, y, w, h) => { const a = w * 0.32, b = h * 0.32; return { d: [P([[x + a, y], [x + w - a, y], [x + w - a, y + b], [x + w, y + b], [x + w, y + h - b], [x + w - a, y + h - b], [x + w - a, y + h], [x + a, y + h], [x + a, y + h - b], [x, y + h - b], [x, y + b], [x + a, y + b]])], text: [0.3, 0.3, 0.4, 0.4] }; }, [110, 110]],
  heart: ['Heart', 'Shapes', (x, y, w, h) => ({ d: ['M' + fx(x + w / 2) + ' ' + fx(y + h * 0.28) + ' C' + fx(x + w / 2) + ' ' + fx(y) + ' ' + fx(x) + ' ' + fx(y) + ' ' + fx(x) + ' ' + fx(y + h * 0.32) + ' C' + fx(x) + ' ' + fx(y + h * 0.6) + ' ' + fx(x + w * 0.35) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w / 2) + ' ' + fx(y + h) + ' C' + fx(x + w * 0.65) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w) + ' ' + fx(y + h * 0.6) + ' ' + fx(x + w) + ' ' + fx(y + h * 0.32) + ' C' + fx(x + w) + ' ' + fx(y) + ' ' + fx(x + w / 2) + ' ' + fx(y) + ' ' + fx(x + w / 2) + ' ' + fx(y + h * 0.28) + ' Z'], text: [0.2, 0.25, 0.6, 0.45] }), [120, 110]],
  cloud: ['Cloud', 'Shapes', (x, y, w, h) => { const n = 8, cx = x + w / 2, cy = y + h / 2, rx = w * 0.39, ry = h * 0.32; const pts = []; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } let d = 'M' + fx(pts[0][0]) + ' ' + fx(pts[0][1]); for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; let nx = q[1] - p[1], ny = -(q[0] - p[0]); const mx = (p[0] + q[0]) / 2 - cx, my = (p[1] + q[1]) / 2 - cy; if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; } const L = Math.hypot(nx, ny) || 1; const b = Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.5; d += ' C' + fx(p[0] + nx / L * b) + ' ' + fx(p[1] + ny / L * b) + ' ' + fx(q[0] + nx / L * b) + ' ' + fx(q[1] + ny / L * b) + ' ' + fx(q[0]) + ' ' + fx(q[1]); } return { d: [d + ' Z'], text: [0.18, 0.25, 0.64, 0.5] }; }, [180, 120]],
  cylinder: ['Cylinder', '3D', (x, y, w, h) => { const ry = Math.min(h * 0.14, w * 0.25), cx = x + w / 2, rx = w / 2; return { d: ['M' + fx(x) + ' ' + fx(y + ry) + ellArc(cx, y + ry, rx, ry, Math.PI, 2 * Math.PI) + ' L' + fx(x + w) + ' ' + fx(y + h - ry) + ellArc(cx, y + h - ry, rx, ry, 0, Math.PI) + ' Z', 'M' + fx(x) + ' ' + fx(y + ry) + ellArc(cx, y + ry, rx, ry, Math.PI, 0)], text: [0.05, 2 * ry / h + 0.02, 0.9, 1 - 2 * ry / h - 0.06] }; }, [120, 140]],
  cube: ['Cuboid', '3D', (x, y, w, h) => { const d = Math.min(w, h) * 0.24; return { d: [P([[x, y + d], [x + d, y], [x + w, y], [x + w, y + h - d], [x + w - d, y + h], [x, y + h]]), P([[x, y + d], [x + w - d, y + d], [x + w, y]], false), P([[x + w - d, y + d], [x + w - d, y + h]], false)], text: [0, d / h, 1 - d / w, 1 - d / h] }; }, [150, 130]],
  cone: ['Cone', '3D', (x, y, w, h) => { const ry = Math.min(h * 0.12, w * 0.22), cx = x + w / 2; return { d: ['M' + fx(cx) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y + h - ry) + ellArc(cx, y + h - ry, w / 2, ry, 0, Math.PI) + ' Z'], text: [0.2, 0.4, 0.6, 0.45] }; }, [120, 140]],
  sphere: ['Sphere', '3D', (x, y, w, h) => ({ d: [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), 'M' + fx(x) + ' ' + fx(y + h / 2) + ellArc(x + w / 2, y + h / 2, w / 2, h * 0.14, Math.PI, 0)] }), [120, 120]],
  process: ['Process', 'Flowchart', (x, y, w, h) => [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])], [180, 80]],
  decision: ['Decision', 'Flowchart', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])], text: [0.2, 0.2, 0.6, 0.6] }), [170, 110]],
  terminator: ['Terminator (start / end)', 'Flowchart', (x, y, w, h) => [roundRectD(x, y, w, h, h / 2)], [180, 70]],
  data: ['Data (input / output)', 'Flowchart', (x, y, w, h) => { const s = Math.min(w * 0.2, h * 0.5); return [P([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]])]; }, [180, 80]],
  predefined: ['Predefined process', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), P([[x + w * 0.1, y], [x + w * 0.1, y + h]], false), P([[x + w * 0.9, y], [x + w * 0.9, y + h]], false)], text: [0.12, 0, 0.76, 1] }), [180, 80]],
  document: ['Document', 'Flowchart', (x, y, w, h) => ({ d: ['M' + fx(x) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y + h * 0.82) + ' C' + fx(x + w * 0.75) + ' ' + fx(y + h * 0.66) + ' ' + fx(x + w * 0.55) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w / 2) + ' ' + fx(y + h * 0.85) + ' C' + fx(x + w * 0.4) + ' ' + fx(y + h * 1.02) + ' ' + fx(x + w * 0.2) + ' ' + fx(y + h * 1.04) + ' ' + fx(x) + ' ' + fx(y + h * 0.9) + ' Z'], text: [0, 0, 1, 0.8] }), [170, 100]],
  manual: ['Manual input', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y + h * 0.28], [x + w, y], [x + w, y + h], [x, y + h]])], text: [0, 0.25, 1, 0.75] }), [170, 90]],
  delay: ['Delay', 'Flowchart', (x, y, w, h) => { const r = Math.min(h / 2, w / 2); return ['M' + fx(x) + ' ' + fx(y) + ' L' + fx(x + w - r) + ' ' + fx(y) + ellArc(x + w - r, y + h / 2, r, h / 2, -Math.PI / 2, Math.PI / 2) + ' L' + fx(x) + ' ' + fx(y + h) + ' Z']; }, [160, 80]],
  database: ['Database', 'Flowchart', (x, y, w, h) => SHP.cylinder[2](x, y, w, h), [120, 130]],
  offpage: ['Off-page connector', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h * 0.65], [x + w / 2, y + h], [x, y + h * 0.65]])], text: [0, 0, 1, 0.65] }), [100, 100]],
  preparation: ['Preparation', 'Flowchart', (x, y, w, h) => { const s = Math.min(w * 0.18, h * 0.5); return [P([[x + s, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x + s, y + h], [x, y + h / 2]])]; }, [180, 80]],
  connector: ['Connector', 'Flowchart', (x, y, w, h) => [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2)], [60, 60]],
  rarrow: ['Right arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.4, h * 0.8); return { d: [P([[x, y + t], [x + w - hd, y + t], [x + w - hd, y], [x + w, y + h / 2], [x + w - hd, y + h], [x + w - hd, y + h - t], [x, y + h - t]])], text: [0, 0.3, 0.75, 0.4] }; }, [170, 80]],
  larrow: ['Left arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.4, h * 0.8); return { d: [P([[x + w, y + t], [x + hd, y + t], [x + hd, y], [x, y + h / 2], [x + hd, y + h], [x + hd, y + h - t], [x + w, y + h - t]])], text: [0.25, 0.3, 0.75, 0.4] }; }, [170, 80]],
  uarrow: ['Up arrow', 'Block arrows', (x, y, w, h) => { const t = w * 0.3, hd = Math.min(h * 0.4, w * 0.8); return [P([[x + t, y + h], [x + t, y + hd], [x, y + hd], [x + w / 2, y], [x + w, y + hd], [x + w - t, y + hd], [x + w - t, y + h]])]; }, [80, 160]],
  darrow: ['Down arrow', 'Block arrows', (x, y, w, h) => { const t = w * 0.3, hd = Math.min(h * 0.4, w * 0.8); return [P([[x + t, y], [x + t, y + h - hd], [x, y + h - hd], [x + w / 2, y + h], [x + w, y + h - hd], [x + w - t, y + h - hd], [x + w - t, y]])]; }, [80, 160]],
  lrarrow: ['Left-right arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.25, h * 0.8); return { d: [P([[x, y + h / 2], [x + hd, y], [x + hd, y + t], [x + w - hd, y + t], [x + w - hd, y], [x + w, y + h / 2], [x + w - hd, y + h], [x + w - hd, y + h - t], [x + hd, y + h - t], [x + hd, y + h]])], text: [0.2, 0.3, 0.6, 0.4] }; }, [190, 80]],
  chevron: ['Chevron', 'Block arrows', (x, y, w, h) => { const s = Math.min(w * 0.3, h * 0.5); return { d: [P([[x, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x, y + h], [x + s, y + h / 2]])], text: [0.2, 0, 0.6, 1] }; }, [160, 80]],
  homeplate: ['Pentagon arrow', 'Block arrows', (x, y, w, h) => { const s = Math.min(w * 0.3, h * 0.5); return { d: [P([[x, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x, y + h]])], text: [0, 0, 0.8, 1] }; }, [170, 80]],
  callout: ['Callout', 'Callouts', (x, y, w, h) => { const b = y + h * 0.75; return { d: [P([[x, y], [x + w, y], [x + w, b], [x + w * 0.42, b], [x + w * 0.2, y + h], [x + w * 0.25, b], [x, b]])], text: [0, 0, 1, 0.75] }; }, [190, 110]],
  bubble: ['Speech bubble', 'Callouts', (x, y, w, h) => { const b = h * 0.78; const cx = x + w / 2, cy = y + b / 2; return { d: [ellipseD(cx, cy, w / 2, b / 2), P([[x + w * 0.28, y + b * 0.9], [x + w * 0.15, y + h], [x + w * 0.42, y + b * 0.97]], false)], text: [0.12, 0.08, 0.76, 0.62] }; }, [190, 120]],
  lbrace: ['Left brace {', 'Brackets', (x, y, w, h) => ({ d: ['M' + fx(x + w) + ' ' + fx(y) + ' C' + fx(x + w * 0.4) + ' ' + fx(y) + ' ' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.45) + ' ' + fx(x) + ' ' + fx(y + h / 2) + ' C' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.55) + ' ' + fx(x + w * 0.4) + ' ' + fx(y + h) + ' ' + fx(x + w) + ' ' + fx(y + h)], open: true }), [40, 160]],
  rbrace: ['Right brace }', 'Brackets', (x, y, w, h) => ({ d: ['M' + fx(x) + ' ' + fx(y) + ' C' + fx(x + w * 0.6) + ' ' + fx(y) + ' ' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.45) + ' ' + fx(x + w) + ' ' + fx(y + h / 2) + ' C' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.55) + ' ' + fx(x + w * 0.6) + ' ' + fx(y + h) + ' ' + fx(x) + ' ' + fx(y + h)], open: true }), [40, 160]],
  lbracket: ['Left bracket [', 'Brackets', (x, y, w, h) => ({ d: [P([[x + w, y], [x, y], [x, y + h], [x + w, y + h]], false)], open: true }), [30, 160]],
  rbracket: ['Right bracket ]', 'Brackets', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], false)], open: true }), [30, 160]],
  frame: ['Frame', 'Shapes', (x, y, w, h) => { const t = Math.min(w, h) * 0.12; return { d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), P([[x + t, y + t], [x + w - t, y + t], [x + w - t, y + h - t], [x + t, y + h - t]])], text: [0.12, 0.12, 0.76, 0.76] }; }, [150, 110]],
  donut: ['Ring', 'Shapes', (x, y, w, h) => ({ d: [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), ellipseD(x + w / 2, y + h / 2, w * 0.3, h * 0.3)], text: [0.25, 0.25, 0.5, 0.5] }), [120, 120]],
  eqplus: ['Plus', 'Equation', (x, y, w, h) => { const a = w * 0.4, b = h * 0.4; return { d: [P([[x + a, y], [x + w - a, y], [x + w - a, y + b], [x + w, y + b], [x + w, y + h - b], [x + w - a, y + h - b], [x + w - a, y + h], [x + a, y + h], [x + a, y + h - b], [x, y + h - b], [x, y + b], [x + a, y + b]])], notext: true }; }, [70, 70]],
  eqminus: ['Minus', 'Equation', (x, y, w, h) => ({ d: [P([[x, y + h * 0.4], [x + w, y + h * 0.4], [x + w, y + h * 0.6], [x, y + h * 0.6]])], notext: true }), [70, 70]],
  eqtimes: ['Multiply', 'Equation', (x, y, w, h) => { const t = 0.14; const pts = [[0, t], [t, 0], [0.5, 0.5 - t], [1 - t, 0], [1, t], [0.5 + t, 0.5], [1, 1 - t], [1 - t, 1], [0.5, 0.5 + t], [t, 1], [0, 1 - t], [0.5 - t, 0.5]]; return { d: [P(pts.map(p => [x + p[0] * w, y + p[1] * h]))], notext: true }; }, [70, 70]],
  eqequal: ['Equal', 'Equation', (x, y, w, h) => ({ d: [P([[x, y + h * 0.25], [x + w, y + h * 0.25], [x + w, y + h * 0.42], [x, y + h * 0.42]]) + ' ' + P([[x, y + h * 0.58], [x + w, y + h * 0.58], [x + w, y + h * 0.75], [x, y + h * 0.75]])], notext: true }), [70, 70]]
};
const SHP_SAME = new Set(['process', 'decision', 'data', 'database', 'preparation', 'connector']);
const SHP_CATS = ['Shapes', '3D', 'Flowchart', 'Block arrows', 'Callouts', 'Brackets', 'Equation'];
function shpGeo(s) { const def = SHP[s.t]; if (!def) return null; let r = def[2](s.x, s.y, s.w, s.h); if (Array.isArray(r)) r = { d: r }; return r; }
function shpIcon(kind, size) { const def = SHP[kind]; const n = size || 20; let r = def[2](2, 3, n - 4, n - 6); if (Array.isArray(r)) r = { d: r }; return '<svg viewBox="0 0 ' + n + ' ' + n + '" width="' + n + '" height="' + n + '" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">' + r.d.map(d => '<path d="' + d + '"/>').join('') + '</svg>'; }
// SVG path (M/L/C/Z only) → TikZ path
function pathTikz(d, n) {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || []; let i = 0, out = '', first = true; const num = () => +tok[i++];
  while (i < tok.length) {
    const c = tok[i++].toUpperCase();
    if (c === 'M') { out += (first ? '' : ' ') + '(' + n(num()) + ',' + n(num()) + ')'; first = false; }
    else if (c === 'L') out += ' -- (' + n(num()) + ',' + n(num()) + ')';
    else if (c === 'C') { const a = [num(), num()], b = [num(), num()], e = [num(), num()]; out += ' .. controls (' + n(a[0]) + ',' + n(a[1]) + ') and (' + n(b[0]) + ',' + n(b[1]) + ') .. (' + n(e[0]) + ',' + n(e[1]) + ')'; }
    else if (c === 'Z') out += ' -- cycle';
  }
  return out;
}

// ---------------------------------------------------------------- drawing engine: handwriting + shapes / arrows / text boxes, used by
// drawing blocks in typed notes and by the pages of handwritten notes
const INK_COLORS = ['#1B2430', '#7A828C', '#2F5D8A', '#B3261E', '#2E7D32', '#7A3E9D', '#B86E00'];
const HL_COLORS = ['#FFE45C', '#9BF07A', '#FF9BD2', '#8FD3FF', '#FFB35C'];
const INK_SIZES = [1, 1.6, 2.4, 3.6], HL_W = { 1: 6, 1.6: 10, 2.4: 18, 3.6: 28 };
const lsJson = (k, d) => { try { return JSON.parse(lsGet(k)) || d; } catch (e) { return d; } };
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi || 1e-9) + xi) c = !c; } return c; };
const ZB = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_'; const ZI = {}; for (let i = 0; i < 64; i++) ZI[ZB[i]] = i;
// stroke points [x,y,pressure,...] stored compactly: zig-zag deltas in a base-32 varint alphabet (≈1.3 chars per number)
function zenc(a) { let s = ''; const pv = [0, 0, 0]; for (let i = 0; i < a.length; i++) { const c = i % 3; const v = Math.round(a[i]); const d = v - pv[c]; pv[c] = v; let z = d >= 0 ? 2 * d : -2 * d - 1; do { const lo = z % 32; z = Math.floor(z / 32); s += ZB[lo + (z > 0 ? 32 : 0)]; } while (z > 0); } return s; }
function zdec(s) { const out = []; const pv = [0, 0, 0]; let z = 0, mul = 1; for (let i = 0; i < s.length; i++) { const v = ZI[s[i]]; if (v === undefined) continue; z += (v & 31) * mul; if (v & 32) { mul *= 32; continue; } const d = z % 2 ? -(z + 1) / 2 : z / 2; const c = out.length % 3; pv[c] += d; out.push(pv[c]); z = 0; mul = 1; } return out; }
// drawings that live outside the notes (the scratch panel) register here by id
function inkB(id) { return (Ink.ext && Ink.ext[id]) || state.blocks.get(id); }
function rawPts(s) { if (s.p) return s.p; const a = s.z ? zdec(s.z) : [], q = s.q || 1; if (q !== 1) for (let i = 0; i < a.length; i++) if (i % 3 !== 2) a[i] /= q; return a; }
function sPts(s) { return s.p || s._p || (s._p = rawPts(s)); }
function setPts(s, a) { const q = s.q || 1; s.z = zenc(q === 1 ? a : a.map((v, i) => i % 3 === 2 ? v : v * q)); delete s.p; s._p = q === 1 ? a.map((v, i) => i % 3 === 2 ? v : Math.round(v)) : a.map((v, i) => i % 3 === 2 ? Math.round(v) : Math.round(v * q) / q); delete s._bb; }
const SZN = new WeakMap(), IXS = new WeakMap(); // IXS: array of strokes → its index (js/inkindex.js)
const MANY = 3000; // from here on a page keeps only its strokes' text in memory, not their geometry
const soon = (() => { const q = [], c = new MessageChannel(); c.port1.onmessage = () => { const f = q.shift(); if (f) f(); }; return f => { q.push(f); c.port2.postMessage(0); }; })();
// the area shown can be larger than the drawing's own size (the scratch whiteboard fills the window): _vw/_vh, never saved
const VW = (ink) => ink._vw || ink.w || 1000, VH = (ink) => ink._vh || ink.h || 420;
const BOXY = new Set(Object.keys(SHP).concat(['text', 'tbl', 'img']));
const LINEY = new Set(['line', 'arrow']);
const LINE_TOOLS = { line: ['Line', 'line'], arrow: ['Arrow', 'arrow'], dbl: ['Double arrow', 'arrow'], curve: ['Curved arrow', 'arrow'], elbow: ['Elbow connector', 'arrow'] };
const SHAPE_TOOLS = new Set(Object.keys(SHP).concat(Object.keys(LINE_TOOLS), ['tbl']));
const isPutTool = t => t === 'tbl' || !!LINE_TOOLS[t] || (!!SHP[t] && t !== 'text'), putIcon = t => t === 'tbl' ? Ink.IC.tbl : LINE_TOOLS[t] ? Ink.lineIcon(t) : shpIcon(SHP[t] ? t : 'rect', 18);
const INK_TOUCH = (navigator.maxTouchPoints || 0) > 0 || !!(window.matchMedia && matchMedia('(any-pointer: coarse)').matches); // a touch screen: show the "draw with finger" switch
const INK_KEYS = { s: 'lasso', v: 'select', p: 'pen', h: 'hl', e: 'erase', r: 'rect', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', c: 'curve', t: 'text' };
const LBL_CACHE = new Map();
function lblHtml(t) { let h = LBL_CACHE.get(t); if (h === undefined) { h = textHtml(t); if (LBL_CACHE.size > 400) LBL_CACHE.clear(); LBL_CACHE.set(t, h); } return h; }
const hexRgb = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0x1B2430; return [n >> 16, (n >> 8) & 255, n & 255]; };
const tint = (c, a) => { const [r, g, b] = hexRgb(c); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; };

// iPad: Safari holds back a quick Apple Pencil stroke, or never tells the page of it, while it waits to see if the last one was a tap, the start of
// a double tap, or handwriting for Scribble (developer.apple.com/forums/thread/662874). A resting palm sets this off too. So every touch on the
// drawing is claimed, as Excalidraw does, and a tap is passed on as a click. A stroke whose pointer events are lost all the same is drawn from its
// touch events. claim(): the pencil inks with this tool; quiet(target): leave it alone. tally counts what came in and what was drawn (see #pencil)
function pencilGuard(box, claim, quiet, tally) {
  let seen = false, from = null, on = false, tap = null; // seen: this contact came as pointer events · from: where it began · on: it is being drawn from touch events
  const pen = e => [...e.changedTouches].find(t => t.touchType === 'stylus'), fire = (n, t) => box.dispatchEvent(new PointerEvent(n, { bubbles: true, cancelable: true, pointerId: 9901, pointerType: 'pen', isPrimary: true, button: n === 'pointermove' ? -1 : 0, buttons: n === 'pointerup' ? 0 : 1, pressure: t.force || 0.5, clientX: t.clientX, clientY: t.clientY }));
  const start = t => { fire('pointerdown', t); on = true; tally.saved++; }, hold = e => { if (e.cancelable) e.preventDefault(); };
  box.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') seen = true; }, true);
  box.addEventListener('pointercancel', e => { if (e.pointerType === 'pen') { seen = false; from = null; tally.cut++; } }, true); // (taken away halfway: what follows is drawn too)
  box.addEventListener('touchstart', e => { if (quiet(e.target)) return; hold(e); const t = pen(e), a = e.changedTouches[0]; tap = e.touches.length > 1 ? null : { x: a.clientX, y: a.clientY, t: performance.now(), pen: !!t };
    if (t) { tally.touch++; if (!e.cancelable) tally.loose++; from = { clientX: t.clientX, clientY: t.clientY, force: t.force }; on = false; } }, { passive: false });
  box.addEventListener('touchmove', e => { if (quiet(e.target)) return; hold(e); const t = pen(e); if (!t || !claim()) return; if (!seen && !on) start(from || t); if (on) fire('pointermove', t); }, { passive: false });
  const done = e => { if (!quiet(e.target)) { if (e.type === 'touchend') hold(e); const a = e.changedTouches[0];
      if (tap && a && e.type === 'touchend' && !(tap.pen && claim()) && performance.now() - tap.t < 500 && Math.hypot(a.clientX - tap.x, a.clientY - tap.y) < 5) { const f = document.activeElement; if (f && f !== box && /^(TEXTAREA|INPUT)$/.test(f.tagName)) f.blur(); e.target.dispatchEvent(new PointerEvent('click', { bubbles: true, cancelable: true, detail: 1, pointerType: tap.pen ? 'pen' : 'touch', clientX: a.clientX, clientY: a.clientY })); } }
    tap = null; const t = pen(e); if (!t) return; if (!seen && !on && from && !quiet(e.target) && claim()) start(from); if (on) fire('pointerup', t); seen = on = false; from = null; };
  box.addEventListener('touchend', done, { passive: false }); box.addEventListener('touchcancel', done);
}
// #pencil after the address: a small count, to see on an iPad where strokes go missing
const penTally = { touch: 0, pen: 0, drawn: 0, saved: 0, cut: 0, loose: 0, rubbed: 0, undone: 0 };
if (location.hash === '#pencil') { const el = document.createElement('div'); el.className = 'pentally'; document.addEventListener('DOMContentLoaded', () => document.body.append(el)); if (document.body) document.body.append(el);
  setInterval(() => { const n = penTally; el.textContent = 'Pencil check 2 · touched ' + n.touch + ' · heard ' + n.pen + ' · drawn ' + n.drawn + ' · rescued ' + n.saved + ' · cut ' + n.cut + ' · unclaimed ' + n.loose + ' · scribbled out ' + n.rubbed + ' · undone ' + n.undone; }, 300); }
const Ink = {
  ext: {},
  tool: lsGet('nb.inkTool') || 'pen', color: lsGet('nb.inkColor') || '#1B2430', size: +(lsGet('nb.inkSize') || 2.4), penOnly: lsGet('nb.penOnly') !== '0', penSeen: lsGet('nb.penSeen') === '1', penDown: false, penUpAt: -1e9, snapPages: lsGet('nb.inkSnap') === '1', lastInk: lsGet('nb.inkTool') === 'hl' ? 'hl' : 'pen', hlColor: lsGet('nb.hlColor') || HL_COLORS[0], clip: null, fill: lsGet('nb.inkFill') === '1',
  ctl: {}, active: null,
  // three pens you keep, each with its colour and thickness (the highlighter has its own thickness); what the eraser does; crossing out with the pen
  pens: lsJson('nb.pens', [[0, 2.4], [2, 2.4], [3, 2.4]].map(([i, w]) => ({ c: INK_COLORS[i], w }))), pen: +(lsGet('nb.pen') || 0), hlSize: +(lsGet('nb.hlSize') || lsGet('nb.inkSize') || 2.4),
  rub: Object.assign({ m: 'whole', r: 9, back: 0 }, lsJson('nb.eraser', null)), scrub: lsGet('nb.scrub') !== '0',
  width() { return Ink.tool === 'hl' ? Ink.hlSize : Ink.size; },
  usePen(i) { Ink.pen = i; lsSet('nb.pen', i); Ink.color = Ink.pens[i].c; Ink.size = Ink.pens[i].w; lsSet('nb.inkColor', Ink.color); lsSet('nb.inkSize', Ink.size); Ink.setTool('pen'); },
  keepPen() { Ink.pens[Ink.pen] = { c: Ink.color, w: Ink.size }; lsSet('nb.pens', JSON.stringify(Ink.pens)); lsSet('nb.inkColor', Ink.color); lsSet('nb.inkSize', Ink.size); },
  data(b) { if (!b.ink) b.ink = { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] }; b.ink.strokes = b.ink.strokes || []; b.ink.shapes = b.ink.shapes || []; return b.ink; },
  has(ink) { return !!(ink && (ink.img || (ink.strokes && ink.strokes.length) || (ink.shapes && ink.shapes.length))); }, // a PDF printout counts as content even with no ink on it
  setTool(t) { Ink.tool = t; if (t === 'pen' || t === 'hl') Ink.lastInk = t; lsSet('nb.inkTool', t); Ink.syncBars(); for (const c of Object.values(Ink.ctl)) if (c.box && document.body.contains(c.box)) c.box.dataset.tool = t; },
  sw(w) { w = w || Ink.size; return w < 1.5 ? 1.4 : w < 2 ? 2 : w < 3 ? 3 : 4.5; },
  // palm rejection (like OneNote / GoodNotes): while the pen is on the screen, hovering over it or just lifted, a touch is the hand resting on it — never ink, pan or zoom
  palm(e) { if (!e || e.pointerType !== 'touch') return false; const dt = performance.now() - Ink.penUpAt; return (Ink.penDown && dt < 10000) || dt < 500; },
  notePen() { if (!Ink.penSeen) { Ink.penSeen = true; lsSet('nb.penSeen', '1'); } },
  newShape(t, x, y) {
    let extra = null; if (LINE_TOOLS[t]) { extra = t === 'curve' ? { style: 'curve', bend: 0 } : t === 'elbow' ? { style: 'elbow' } : t === 'dbl' ? { both: 1 } : null; t = LINE_TOOLS[t][1]; }
    const s = Object.assign({ id: uid('s'), t, c: Ink.color, sw: Ink.sw() }, extra || {});
    if (BOXY.has(t)) Object.assign(s, { x, y, w: 0, h: 0 }); else Object.assign(s, { x1: x, y1: y, x2: x, y2: y });
    if (Ink.fill && t !== 'text' && BOXY.has(t) && !(shpGeo(Object.assign({ x: 0, y: 0, w: 10, h: 10 }, s)) || {}).open) s.fill = 1;
    if (t === 'text') { s.w = 280; s.h = 0; }
    if (t === 'tbl') { s.rows = 3; s.cols = 3; s.cells = [['', '', ''], ['', '', ''], ['', '', '']]; delete s.fill; }
    return s;
  },
  // ---- tables inside drawings
  cellRect(s, i, j) { const cw = s.w / (s.cols || 1), ch = s.h / (s.rows || 1); return { x: s.x + j * cw, y: s.y + i * ch, w: cw, h: ch }; },
  cellAt(s, x, y) { const i = Math.max(0, Math.min((s.rows || 1) - 1, Math.floor((y - s.y) / (s.h / (s.rows || 1))))); const j = Math.max(0, Math.min((s.cols || 1) - 1, Math.floor((x - s.x) / (s.w / (s.cols || 1))))); return [i, j]; },
  // selected cells of a table in a drawing (Nov 11, user): click a cell of a selected table, drag or Shift-click for several
  cellSel(ctl) { const c = ctl && ctl.cs; if (!c || ctl.label || ctl.sel.size !== 1 || !ctl.sel.has(c.s) || c.s.t !== 'tbl') return null; Ink.tblFix(c.s);
    const cl = (v, n) => Math.max(0, Math.min(n - 1, v)); c.a = [cl(c.a[0], c.s.rows), cl(c.a[1], c.s.cols)]; c.b = [cl(c.b[0], c.s.rows), cl(c.b[1], c.s.cols)];
    return Object.assign(c, { r0: Math.min(c.a[0], c.b[0]), r1: Math.max(c.a[0], c.b[0]), c0: Math.min(c.a[1], c.b[1]), c1: Math.max(c.a[1], c.b[1]) }); },
  cellsTsv(c) { const out = []; for (let i = c.r0; i <= c.r1; i++) { const r = []; for (let j = c.c0; j <= c.c1; j++) r.push(String(c.s.cells[i][j] || '').replace(/[\t\n]/g, ' ')); out.push(r.join('\t')); } return out.join('\n'); },
  inTblInside(s, q, k) { const e = 7 / (k || 1); return q[0] > s.x + e && q[0] < s.x + s.w - e && q[1] > s.y + e && q[1] < s.y + s.h - e; },
  aimCell(s, q) { if (s && s.t === 'tbl' && q) s._cell = Ink.cellAt(s, q[0], q[1]); return s; },
  tblFix(s) { s.rows = Math.max(1, s.rows || 1); s.cols = Math.max(1, s.cols || 1); s.cells = s.cells || []; for (let i = 0; i < s.rows; i++) { s.cells[i] = s.cells[i] || []; for (let j = 0; j < s.cols; j++) if (s.cells[i][j] == null) s.cells[i][j] = ''; s.cells[i].length = s.cols; } s.cells.length = s.rows; },
  // ---- geometry
  shapeMap(ink) { const m = {}; for (const s of ink.shapes || []) m[s.id] = s; return m; },
  boxOf(s) { return { x: s.x, y: s.y, w: s.w, h: s.t === 'text' ? (s.h || s._h || 34) : s.h }; },
  center(s) { const b = Ink.boxOf(s); return [b.x + b.w / 2, b.y + b.h / 2]; },
  boundary(s, toward) {
    const b = Ink.boxOf(s); const c = [b.x + b.w / 2, b.y + b.h / 2]; const hw = Math.max(1, b.w / 2), hh = Math.max(1, b.h / 2);
    const dx = toward[0] - c[0], dy = toward[1] - c[1]; const L = Math.hypot(dx, dy); if (L < 1) return c;
    let t;
    if (s.t === 'ellipse') t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
    else if (s.t === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else t = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hh / Math.max(1e-6, Math.abs(dy)));
    t = Math.min(t, 1) + 5 / L;
    return [c[0] + dx * t, c[1] + dy * t];
  },
  // where an attached arrow end aims: the spot it was attached at (f = [u, v] of the shape's box), else the centre
  anchorPt(s, f) { const b = Ink.boxOf(s); if (!f) return [b.x + b.w / 2, b.y + b.h / 2]; return [b.x + f[0] * b.w, b.y + f[1] * b.h]; },
  // where an attached end is drawn: exactly the spot it was attached at; arrows attached before v201 stop at the outline, aimed at the centre
  exitPt(s, f, toward) { return f ? Ink.anchorPt(s, f) : Ink.boundary(s, toward); },
  // attach end 1 or 2 of a line to a shape at the point (x, y): it stays exactly there and moves with the shape
  bindEnd(s, which, sh, x, y) {
    s['a' + which] = sh.id; const b = Ink.boxOf(sh); const u = (x - b.x) / Math.max(1, b.w), v = (y - b.y) / Math.max(1, b.h);
    s['f' + which] = [+u.toFixed(4), +v.toFixed(4)]; return s;
  },
  ends(s, map) { const g = Ink.lineGeo(s, map); return [g.a, g.b]; },
  // geometry of a line / arrow: straight, curved (one bend through a handle) or elbow (right angles)
  lineGeo(s, map) {
    const A = s.a1 && map[s.a1], Bs = s.a2 && map[s.a2];
    const f1 = A ? s.f1 : null, f2 = Bs ? s.f2 : null;
    const r1 = A ? Ink.anchorPt(A, f1) : [s.x1, s.y1], r2 = Bs ? Ink.anchorPt(Bs, f2) : [s.x2, s.y2];
    if (s.style === 'curve') {
      const dx = r2[0] - r1[0], dy = r2[1] - r1[1]; const L = Math.hypot(dx, dy) || 1; const nx = -dy / L, ny = dx / L; const bend = s.bend || 0;
      const m = [(r1[0] + r2[0]) / 2, (r1[1] + r2[1]) / 2]; const q = [m[0] + nx * 2 * bend, m[1] + ny * 2 * bend];
      const a = A ? Ink.exitPt(A, f1, q) : r1, b = Bs ? Ink.exitPt(Bs, f2, q) : r2;
      const c1 = [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1])], c2 = [b[0] + 2 / 3 * (q[0] - b[0]), b[1] + 2 / 3 * (q[1] - b[1])];
      const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; pts.push([u * u * a[0] + 2 * u * t * q[0] + t * t * b[0], u * u * a[1] + 2 * u * t * q[1] + t * t * b[1]]); }
      return { a, b, pts, d: 'M' + fx(a[0]) + ' ' + fx(a[1]) + ' C' + fx(c1[0]) + ' ' + fx(c1[1]) + ' ' + fx(c2[0]) + ' ' + fx(c2[1]) + ' ' + fx(b[0]) + ' ' + fx(b[1]), mid: pts[12], endFrom: q, startFrom: q, n: [nx, ny], m };
    }
    if (s.style === 'elbow') {
      const horiz = Math.abs(r2[0] - r1[0]) >= Math.abs(r2[1] - r1[1]); let a, b, pts;
      if (horiz) { const sx = Math.sign(r2[0] - r1[0]) || 1; a = A ? Ink.exitPt(A, f1, [r1[0] + sx * 1e4, r1[1]]) : r1; b = Bs ? Ink.exitPt(Bs, f2, [r2[0] - sx * 1e4, r2[1]]) : r2; const mx = (a[0] + b[0]) / 2; pts = [a, [mx, a[1]], [mx, b[1]], b]; }
      else { const sy = Math.sign(r2[1] - r1[1]) || 1; a = A ? Ink.exitPt(A, f1, [r1[0], r1[1] + sy * 1e4]) : r1; b = Bs ? Ink.exitPt(Bs, f2, [r2[0], r2[1] - sy * 1e4]) : r2; const my = (a[1] + b[1]) / 2; pts = [a, [a[0], my], [b[0], my], b]; }
      const ef = Math.hypot(pts[2][0] - b[0], pts[2][1] - b[1]) > 1 ? pts[2] : a, sf = Math.hypot(pts[1][0] - a[0], pts[1][1] - a[1]) > 1 ? pts[1] : b;
      return { a, b, pts, d: P(pts, false), mid: [(pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2], endFrom: ef, startFrom: sf };
    }
    let a = r1, b = r2; if (A) a = Ink.exitPt(A, f1, r2); if (Bs) b = Ink.exitPt(Bs, f2, r1);
    return { a, b, pts: [a, b], d: P([a, b], false), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], endFrom: a, startFrom: b };
  },
  textRect(s) {
    if (s.t === 'text') return Ink.boxOf(s);
    const g = shpGeo(s); const fr = (g && g.text) || [0, 0, 1, 1]; const pad = 6;
    return { x: s.x + fr[0] * s.w + pad, y: s.y + fr[1] * s.h, w: Math.max(10, fr[2] * s.w - 2 * pad), h: Math.max(10, fr[3] * s.h) };
  },
  bboxOf(it, ink) {
    if (it.t === 'pen' || it.t === 'hl' || !it.t || it.z || it.p) {
      if (!it.id || it.z || it.p) {
        if (it._bb) return it._bb;
        const p = sPts(it); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
        const r = (it.w || 2) / 2; return (it._bb = { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r });
      }
    }
    if (BOXY.has(it.t)) return Ink.boxOf(it);
    const g = Ink.lineGeo(it, Ink.shapeMap(ink)); const xs = g.pts.map(p => p[0]), ys = g.pts.map(p => p[1]); const x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  },
  segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); },
  hitShape(s, x, y, tol, map) {
    if (BOXY.has(s.t)) { const b = Ink.boxOf(s); return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol; }
    const g = Ink.lineGeo(s, map); for (let i = 1; i < g.pts.length; i++) if (Ink.segDist([x, y], g.pts[i - 1], g.pts[i]) < tol + (s.sw || 3)) return true; return false;
  },
  hitStroke(s, x, y, tol) { const p = sPts(s); const r = tol + (s.w || 2) / 2; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i] - x) < r && Math.abs(p[i + 1] - y) < r && Math.hypot(p[i] - x, p[i + 1] - y) < r) return true; for (let i = 3; i < p.length; i += 3) if (Ink.segDist([x, y], [p[i - 3], p[i - 2]], [p[i], p[i + 1]]) < r) return true; return false; },
  hit(ink, x, y, tol, shapesOnly) {
    const map = Ink.shapeMap(ink); const sh = ink.shapes || [];
    for (let i = sh.length - 1; i >= 0; i--) if (LINEY.has(sh[i].t) && Ink.hitShape(sh[i], x, y, tol, map)) return { s: sh[i] };
    for (let i = sh.length - 1; i >= 0; i--) if (BOXY.has(sh[i].t) && sh[i].t !== 'img' && Ink.hitShape(sh[i], x, y, tol, map)) return { s: sh[i] };
    if (shapesOnly) return null;
    const st = Ink.ix(ink).query(x - tol, y - tol, x + tol, y + tol);
    for (let i = st.length - 1; i >= 0; i--) if (Ink.hitStroke(st[i], x, y, tol)) return { st: st[i] };
    for (let i = sh.length - 1; i >= 0; i--) if (sh[i].t === 'img' && Ink.hitShape(sh[i], x, y, 0, map)) return { s: sh[i] };
    return null;
  },
  // ---- painting
  // printouts: a page image under the ink
  _img: {},
  imgFor(id) {
    if (!id) return null; let e = Ink._img[id]; if (e) return e;
    e = Ink._img[id] = { img: new Image(), ok: false, p: null };
    e.p = new Promise(res => { e.img.onload = () => { e.ok = true; res(e); Ink.onImgLoaded(id); }; e.img.onerror = () => res(e); });
    e.img.src = picSrc(id); return e;
  },
  onImgLoaded(id) {
    document.querySelectorAll('.blk').forEach(el => { const b = state.blocks.get(el.dataset.id); if (!b || !b.ink || (b.ink.img !== id && !(b.ink.shapes || []).some(s => s.img === id))) return; const box = el.querySelector('.drawbox'); const c = Ink.ctl[b.id]; if (c && c.box === box) c.repaint(); else if (box) Ink.paint(box, Ink.data(b)); });
  },
  // pictures lie on the paper, under the ink (tldraw shows them itself where it draws the page)
  pics: ink => (ink.shapes || []).filter(s => s.t === 'img'),
  picKey: ink => Ink.pics(ink).map(s => [s.img.length > 99 ? s.id : s.img, s.x, s.y, s.w, s.h, Ink.imgFor(s.img).ok ? '+' : '-'].join(',')).join(';'),
  bg(ctx, ink, W, H, k, edit, bare) { Ink.paper(ctx, ink, W, H, k, edit); if (!bare) for (const s of Ink.pics(ink)) { const e = Ink.imgFor(s.img); if (e.ok) ctx.drawImage(e.img, s.x * k, s.y * k, s.w * k, s.h * k); } },
  paper(ctx, ink, W, H, k, edit) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    if (ink.img) { const e = Ink.imgFor(ink.img); if (e.ok) ctx.drawImage(e.img, 0, 0, W, Math.min(H, (ink.ih || ink.h || 1) * W / (ink.w || 1000))); return; } // extra space added below stays blank
    const bg = ink.bg || 'plain';
    if (bg === 'plain') return; // blank means blank
    ctx.strokeStyle = bg === 'grid' ? 'rgba(47,93,138,.13)' : 'rgba(47,93,138,.17)'; ctx.lineWidth = 1;
    const step = (ink.w === 850 ? 34 : 32) * k; ctx.beginPath();
    for (let y = step * (ink.w === 850 ? 2.5 : 1); y < H; y += step) { ctx.moveTo(0, Math.round(y) + .5); ctx.lineTo(W, Math.round(y) + .5); }
    if (bg === 'grid') for (let x = step; x < W; x += step) { ctx.moveTo(Math.round(x) + .5, 0); ctx.lineTo(Math.round(x) + .5, H); }
    ctx.stroke();
    if (bg === 'lines' && ink.w === 850) { ctx.strokeStyle = 'rgba(179,38,30,.22)'; ctx.beginPath(); ctx.moveTo(Math.round(70 * k) + .5, 0); ctx.lineTo(Math.round(70 * k) + .5, H); ctx.stroke(); }
  },
  stroke(ctx, s, k, pts) {
    let p = pts || (Ink.brief && !s._p ? rawPts(s) : sPts(s)); if (!p || p.length < 3) return; if (s.tl && s.t === 'hl' && p.length > 6) p = InkLine.steady(p);
    ctx.save();
    if (s.t === 'hl') { ctx.globalAlpha = HL_COLORS.includes(s.c) ? 0.55 : 0.32; ctx.globalCompositeOperation = 'multiply'; }
    ctx.strokeStyle = s.c; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (p.length === 3) { ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, Math.max(0.6, s.w * k * (0.5 + p[2] / 100) / 2), 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    const n = p.length / 3; const X = (i) => p[i * 3] * k, Y = (i) => p[i * 3 + 1] * k; const MX = (i) => (p[i * 3] + p[i * 3 + 3]) / 2 * k, MY = (i) => (p[i * 3 + 1] + p[i * 3 + 4]) / 2 * k;
    if (s.t === 'hl') { ctx.lineWidth = s.w * k; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); if (n === 2) ctx.lineTo(X(1), Y(1)); else { ctx.lineTo(MX(0), MY(0)); for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), MX(i), MY(i)); ctx.lineTo(X(n - 1), Y(n - 1)); } ctx.stroke(); ctx.restore(); return; }
    ctx.fillStyle = s.c; let path = !pts && s._pp === p && s._pw === s.w ? s._path : null; // the shape is made once, in page units, and used at every zoom
    if (!path) { path = InkLine.trace(InkLine.outline(p, s.w, s.tl), new Path2D()); if (!pts && !Ink.brief) { s._path = path; s._pp = p; s._pw = s.w; } }
    ctx.scale(k, k); ctx.fill(path); if (s.w * k < 1) { ctx.lineWidth = 0.35 / k; ctx.stroke(path); } ctx.restore(); // (a small picture of the page: thin lines stay visible)
  },
  headPath(a, b, sw) { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const L = 10 + sw * 2.4, W = 0.42; const p1 = [b[0] - L * Math.cos(ang - W), b[1] - L * Math.sin(ang - W)], p2 = [b[0] - L * Math.cos(ang + W), b[1] - L * Math.sin(ang + W)]; return [p1, b, p2]; },
  svgShape(s, map, o) {
    const sw = s.sw || 3; const c = s.c || '#1B2430'; const fill = s.fill ? tint(c, 0.12) : 'none'; const f = (n) => Math.round(n * 10) / 10;
    let g = '';
    if (s.t === 'tbl') {
      Ink.tblFix(s); const fs = (s.fs || 20);
      g += '<rect x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="' + f(s.h) + '" fill="' + (s.fill ? fill : '#ffffff') + '" fill-opacity="' + (s.fill ? 1 : 0.001) + '" stroke="' + c + '" stroke-width="' + sw + '"/>';
      if (s.head) { const r0 = Ink.cellRect(s, 0, 0); g += '<rect x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="' + f(r0.h) + '" fill="' + tint(c, 0.12) + '" stroke="none"/>'; }
      for (let i = 1; i < s.rows; i++) { const y = s.y + i * s.h / s.rows; g += '<line x1="' + f(s.x) + '" y1="' + f(y) + '" x2="' + f(s.x + s.w) + '" y2="' + f(y) + '" stroke="' + c + '" stroke-width="' + Math.max(1, sw * 0.6) + '"/>'; }
      for (let j = 1; j < s.cols; j++) { const x = s.x + j * s.w / s.cols; g += '<line x1="' + f(x) + '" y1="' + f(s.y) + '" x2="' + f(x) + '" y2="' + f(s.y + s.h) + '" stroke="' + c + '" stroke-width="' + Math.max(1, sw * 0.6) + '"/>'; }
      for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) {
        const t = s.cells[i][j]; if (!t || (s._editing && s._cell && s._cell[0] === i && s._cell[1] === j)) continue; const r = Ink.cellRect(s, i, j);
        g += '<foreignObject x="' + f(r.x + 4) + '" y="' + f(r.y + 2) + '" width="' + f(r.w - 8) + '" height="' + f(r.h - 4) + '" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-b" style="width:' + f(r.w - 8) + 'px;height:' + f(r.h - 4) + 'px;font-size:' + fs + 'px;color:#1B2430' + (s.head && i === 0 ? ';font-weight:600' : '') + '">' + lblHtml(t) + '</div></foreignObject>';
      }
      return g;
    }
    if (s.t === 'img') return '<image href="' + esc(picSrc(s.img)) + '" x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="' + f(s.h) + '" preserveAspectRatio="none"/>';
    const geo = SHP[s.t] ? shpGeo(s) : null;
    if (geo) {
      const hole = s.t === 'frame' || s.t === 'donut';
      if (hole) g = '<path d="' + geo.d.join(' ') + '" fill-rule="evenodd" fill="' + fill + '" stroke="' + c + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
      else geo.d.forEach((d, i) => { g += '<path d="' + d + '" fill="' + (i === 0 && !geo.open ? fill : 'none') + '" stroke="' + c + '" stroke-width="' + sw + '" stroke-linejoin="round" stroke-linecap="round"/>'; });
    } else if (LINEY.has(s.t)) {
      const L = Ink.lineGeo(s, map); const hp = (from, to) => '<polyline points="' + Ink.headPath(from, to, sw).map(p => f(p[0]) + ',' + f(p[1])).join(' ') + '" fill="none" stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"/>';
      g = '<path d="' + L.d + '" fill="none" stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"' + (s.dash ? ' stroke-dasharray="' + sw * 3 + ' ' + sw * 2.5 + '"' : '') + '/>';
      if (s.t === 'arrow') { g += hp(L.endFrom, L.b); if (s.both) g += hp(L.startFrom, L.a); }
    }
    if (s.txt && !s._editing) {
      const fs = s.fs || 22; const col = s.t === 'text' ? c : '#1B2430';
      if (s.t === 'text') g += '<foreignObject x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="2000" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-t" data-sid="' + s.id + '" style="width:' + f(s.w) + 'px;font-size:' + fs + 'px;color:' + col + '">' + lblHtml(s.txt) + '</div></foreignObject>';
      else if (BOXY.has(s.t)) { const r = Ink.textRect(s); g += '<foreignObject x="' + f(r.x) + '" y="' + f(r.y) + '" width="' + f(r.w) + '" height="' + f(r.h) + '" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-b" style="width:' + f(r.w) + 'px;height:' + f(r.h) + 'px;font-size:' + fs + 'px;color:' + col + '">' + lblHtml(s.txt) + '</div></foreignObject>'; }
      else { const L = Ink.lineGeo(s, map); const mx = L.mid[0], my = L.mid[1]; g += '<foreignObject x="' + f(mx - 160) + '" y="' + f(my - 100) + '" width="320" height="200" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-a" style="font-size:' + (fs * 0.9) + 'px;color:' + c + '"><span>' + lblHtml(s.txt) + '</span></div></foreignObject>'; }
    }
    return g;
  },
  svgInner(ink, o) {
    const map = Ink.shapeMap(ink); let h = '';
    const ctl = o && o.ctl, tl = !!(ctl && ctl.box.classList.contains('tl')); if (!tl) for (const s of ink.shapes || []) if (s.t !== 'img') h += Ink.svgShape(s, map, o); // (tldraw shows the things on the page and what is selected)
    if (ctl && ctl.temp) h += '<g opacity=".85">' + Ink.svgShape(ctl.temp, map, o) + '</g>';
    if (ctl) {
      const k = ctl.box._k || 1; const hs = 5 / k;
      const gb = Ink.groupBox(ctl, ink), line1 = ctl.sel.size === 1 && LINEY.has([...ctl.sel][0].t);
      if (gb && !tl) { h += '<rect x="' + gb.x + '" y="' + gb.y + '" width="' + gb.w + '" height="' + gb.h + '" fill="rgba(47,93,138,.04)" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" stroke-dasharray="' + (5 / k) + ' ' + (3 / k) + '"/>'; for (const p of Ink.groupHandles(gb)) h += '<rect x="' + (p[0] - hs) + '" y="' + (p[1] - hs) + '" width="' + 2 * hs + '" height="' + 2 * hs + '" rx="' + (1.5 / k) + '" fill="#fff" stroke="#2F5D8A" stroke-width="' + (1.4 / k) + '"/>'; }
      if (ctl.lasso && ctl.lasso.length > 3) h += '<polyline points="' + ctl.lasso.map(v => v.toFixed(1)).join(' ') + '" fill="rgba(47,93,138,.06)" stroke="#2F5D8A" stroke-width="' + (1.3 / k) + '" stroke-dasharray="' + (4 / k) + ' ' + (3 / k) + '"/>';
      if (!gb && !tl) for (const it of ctl.sel) { const b = Ink.bboxOf(it, ink); h += '<rect x="' + (b.x - 4 / k) + '" y="' + (b.y - 4 / k) + '" width="' + (b.w + 8 / k) + '" height="' + (b.h + 8 / k) + '" fill="none" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" stroke-dasharray="' + (4 / k) + ' ' + (3 / k) + '"/>'; }
      if (ctl.sel.size === 1 && (!tl || line1)) { const one = [...ctl.sel][0]; Ink.handles(one, ink).forEach((p, i) => { h += LINEY.has(one.t) && i === 2 ? '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + hs * 1.1 + '" fill="#2F5D8A" stroke="#fff" stroke-width="' + (1.4 / k) + '"><title>Drag to curve the line</title></circle>' : '<rect x="' + (p[0] - hs) + '" y="' + (p[1] - hs) + '" width="' + 2 * hs + '" height="' + 2 * hs + '" rx="' + (1.5 / k) + '" fill="#fff" stroke="#2F5D8A" stroke-width="' + (1.4 / k) + '"/>'; }); }
      { const cs = Ink.cellSel(ctl); if (cs) { const a = Ink.cellRect(cs.s, cs.r0, cs.c0), z = Ink.cellRect(cs.s, cs.r1, cs.c1), an = Ink.cellRect(cs.s, cs.a[0], cs.a[1]);
        h += '<rect class="tcsel" x="' + a.x + '" y="' + a.y + '" width="' + (z.x + z.w - a.x) + '" height="' + (z.y + z.h - a.y) + '" fill="rgba(47,93,138,.14)" stroke="#2F5D8A" stroke-width="' + (2 / k) + '" pointer-events="none"/>';
        h += '<rect x="' + (an.x + 1.5 / k) + '" y="' + (an.y + 1.5 / k) + '" width="' + (an.w - 3 / k) + '" height="' + (an.h - 3 / k) + '" fill="none" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" pointer-events="none"/>'; } }
      if (ctl.marquee) { const m = ctl.marquee; h += '<rect x="' + Math.min(m[0], m[2]) + '" y="' + Math.min(m[1], m[3]) + '" width="' + Math.abs(m[2] - m[0]) + '" height="' + Math.abs(m[3] - m[1]) + '" fill="rgba(47,93,138,.07)" stroke="#2F5D8A" stroke-width="' + (1 / k) + '"/>'; }
    }
    return h;
  },
  // a selection of several things, or of handwriting, gets one box with corner handles (scale) — like OneNote
  groupBox(ctl, ink) {
    const items = [...ctl.sel]; if (!items.length || ctl.label) return null; if (items.length === 1 && items[0].id) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const it of items) { const b = Ink.bboxOf(it, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const pd = 6 / (ctl.box._k || 1); return { x: x0 - pd, y: y0 - pd, w: x1 - x0 + 2 * pd, h: y1 - y0 + 2 * pd };
  },
  // pages far off-screen give their canvas memory back (lets you zoom in on long notebooks)
  watchVis(box) {
    if (!('IntersectionObserver' in window)) return;
    if (!Ink._vio) Ink._vio = new IntersectionObserver(es => { for (const e of es) { const bx = e.target; bx._vis = e.isIntersecting; if (!bx._vis && !bx._stale && !(Ink.active && Ink.active.box === bx)) { const cv = bx.querySelector('canvas'); const b = inkB(bx.dataset.ink); if (cv && cv.width > 1 && b) Ink.paint(bx, Ink.data(b)); continue; } /* perf: a page far off screen gives its canvas memory back */ if (bx._vis && bx._stale) { bx._stale = false; const id = bx.dataset.ink; const b = inkB(id); if (!b) continue; const c = Ink.ctl[id]; if (c && c.box === bx) c.repaint(); else Ink.paint(bx, Ink.data(b)); } } }, { root: $('scroll'), rootMargin: '1600px 1600px' });
    if (!box._watched) { box._watched = true; Ink._vio.observe(box); }
  },
  groupHandles(g) { return [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]]; },
  copySel(ctl, cut) {
    const b = inkB(ctl.id); if (!b || !ctl.sel.size) return; const ink = Ink.data(b); const map = Ink.shapeMap(ink);
    const items = [...ctl.sel].map(it => { const c = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); if (c.id && LINEY.has(c.t)) { const [a, e] = Ink.ends(it, map); c.x1 = a[0]; c.y1 = a[1]; c.x2 = e[0]; c.y2 = e[1]; } return c; });
    Ink.clip = { items, from: ctl.id, n: 0 }; Ink.syncBars();
    if (cut) Ink.delSel(ctl); toast((cut ? 'Cut ' : 'Copied ') + items.length + (items.length === 1 ? ' item' : ' items') + ' — ⌘V or Paste to put ' + (items.length === 1 ? 'it' : 'them') + ' on any page');
  },
  paste(ctl) {
    const C0 = Ink.clip; const b = ctl && inkB(ctl.id); if (!C0 || !b) return; const ink = Ink.data(b); const before = snap([ctl.id]);
    const off = C0.from === ctl.id ? 24 * (++C0.n) : 0; const idmap = {}; const out = [];
    for (const it of C0.items) { const c = JSON.parse(JSON.stringify(it)); if (c.id) idmap[c.id] = c.id = uid('s'); out.push(c); }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const tmp = { strokes: [], shapes: [] };
    for (const c of out) { if (c.id) { if (LINEY.has(c.t)) { c.a1 = idmap[c.a1]; c.a2 = idmap[c.a2]; if (!c.a1) { delete c.a1; delete c.f1; } if (!c.a2) { delete c.a2; delete c.f2; } } } }
    for (const c of out) { const bb = Ink.bboxOf(c, tmp); x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); }
    const W = ink.w || 1000, H = ink.h || 420; let dx = off, dy = off; if (x1 + dx > W) dx = Math.max(-x0, W - x1); if (y1 + dy > H) dy = Math.max(-y0, H - y1);
    for (const c of out) { if (c.id) { if (BOXY.has(c.t)) { c.x += dx; c.y += dy; } else { c.x1 += dx; c.y1 += dy; c.x2 += dx; c.y2 += dy; } ink.shapes.push(c); } else { setPts(c, sPts(c).map((v, i) => i % 3 === 2 ? v : i % 3 === 0 ? v + dx : v + dy)); ink.strokes.push(c); } }
    if (!['select', 'lasso'].includes(Ink.tool)) Ink.setTool('lasso');
    ctl.sel = new Set(out); Ink.active = ctl; ctl.repaint(); ctl.save('paste', before); Ink.syncBars();
  },
  // ---- pictures: picked, pasted or dropped; each is stored once, and the drawing keeps its name and place
  pickPic(ctl) { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.multiple = true; i.onchange = () => Ink.addPics(ctl, [...i.files]); i.click(); },
  async addPics(ctl, files, at) {
    const id = ctl.id, made = []; let failed = 0;
    for (const file of files.filter(f => f && /^image\//.test(f.type))) try {
      const blob = await normalizeImage(file); let st; try { st = await storeImage(blob); } catch (e) { if (blob.size > 350000) throw e; st = await storeImage(blob, true); }
      const img = st.asset || st.data, e = Ink.imgFor(img); await e.p; if (!e.ok) throw new Error('not a picture'); made.push({ img, w: e.img.naturalWidth || 300, h: e.img.naturalHeight || 200 });
    } catch (e) { failed++; }
    if (failed) toast('Couldn’t add ' + (failed > 1 ? failed + ' pictures' : 'the picture')); const b = inkB(id); if (!b || !made.length) return;
    const ink = Ink.data(b), W = ink.w || 1000, H = ink.h || 420, box = ctl.box, k = box._k || 1, r = box.getBoundingClientRect(), before = snap([id]);
    const c = at || [(Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2 - r.left, (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2 - r.top].map(v => v / k); // (the middle of what is in view)
    const out = made.map((m, i) => { const z = Math.min(1, W * 0.5 / m.w, H * 0.6 / m.h), w = m.w * z, h = m.h * z, put = (v, s, max) => Math.round(Math.max(0, Math.min(max - s, v - s / 2 + i * 24))); return { id: uid('s'), t: 'img', img: m.img, x: put(c[0], w, W), y: put(c[1], h, H), w: Math.round(w), h: Math.round(h) }; });
    ink.shapes.push(...out); Ink.setTool('select'); ctl.sel = new Set(out); Ink.active = ctl; ctl.repaint(); ctl.save('add picture', before); Ink.syncBars();
  },
  handles(it, ink) {
    if (!it.t || it.t === 'pen' || it.t === 'hl') return [];
    if (BOXY.has(it.t)) { const b = Ink.boxOf(it); return it.t === 'text' ? [[b.x + b.w, b.y + b.h / 2]] : [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]; }
    const g = Ink.lineGeo(it, Ink.shapeMap(ink)); const sg = (it.bend || 0) < 0 ? -1 : 1, d = it.style === 'elbow' ? 0 : 16;
    // the bend handle sits just off the line, so grabbing the arrow itself moves it instead of bending it
    let n = g.n; if (!n) { const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], L = Math.hypot(dx, dy) || 1; n = [-dy / L, dx / L]; }
    return [g.a, g.b, [g.mid[0] + n[0] * d * sg, g.mid[1] + n[1] * d * sg]];
  },
  // ---- the picture of the strokes. It is drawn once into a layer of its own (box._cache) and copied to the page; a change redraws only
  // the places the index says changed, so writing, erasing and undo cost the same on a page with ten strokes or a million.
  ix(ink) { const S = ink.strokes || (ink.strokes = []); let x = IXS.get(S); if (!x || x.n !== S.length) IXS.set(S, x = window.NBInkIndex.make(S, Ink.boxOfStroke)); return x; },
  boxOfStroke(s) { if (s.p || !s.z) { delete s._bb; return Ink.bboxOf(s); } const [x0, y0, x1, y1] = window.NBInkIndex.bounds(s.z, s.q), r = (s.w || 2) / 2; return { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r }; },
  loosen(id) { const b = inkB(id), c = Ink.ctl[id]; if (!b || !b.ink || !c || !c.sel.size) return; const x = Ink.ix(b.ink); Ink.settle(x); x.loose = new Map(); for (const s of c.sel) if (!s.id) x.loose.set(s, [s.z, s.c, s.w, s.t]); },
  settle(x) { if (x.loose) for (const [s, a] of x.loose) if (s.z !== a[0] || s.c !== a[1] || s.w !== a[2] || s.t !== a[3]) { x.moved(s); x.loose.set(s, [s.z, s.c, s.w, s.t]); } },
  // draw these places again from the strokes: c2 a canvas with the layout of layer c, bbs boxes in page units
  patch(c2, c, ink, x, bbs, hide) {
    const { dpr, ox, oy, k, pw, ph } = c; let rs = [];
    for (const b of bbs) { const x0 = Math.max(0, Math.floor((b.x * k - ox) * dpr) - 3), y0 = Math.max(0, Math.floor((b.y * k - oy) * dpr) - 3), x1 = Math.min(pw, Math.ceil(((b.x + b.w) * k - ox) * dpr) + 3), y1 = Math.min(ph, Math.ceil(((b.y + b.h) * k - oy) * dpr) + 3); if (x1 > x0 && y1 > y0) rs.push([x0, y0, x1, y1]); }
    if (!rs.length) return rs; if (rs.length > 30) { // very many places: the 64 px tiles they touch
      const T = 64, on = new Set(), at = (i, j) => j * 4096 + i; for (const r of rs) for (let j = r[1] >> 6; j * T < r[3]; j++) for (let i = r[0] >> 6; i * T < r[2]; i++) on.add(at(i, j)); rs = [];
      for (let j = 0; j * T < ph; j++) for (let i = 0; i * T < pw; i++) if (on.has(at(i, j))) { const i0 = i; while (on.has(at(i + 1, j))) i++; rs.push([i0 * T, j * T, Math.min(pw, (i + 1) * T), Math.min(ph, (j + 1) * T)]); }
    }
    c2.save(); c2.setTransform(1, 0, 0, 1, 0, 0); c2.beginPath(); for (const r of rs) c2.rect(r[0], r[1], r[2] - r[0], r[3] - r[1]); c2.clip();
    c2.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); Ink.bg(c2, ink, c.cssW, c.cssH, k, c.edit);
    const near = new Set(); for (const r of rs) for (const s of x.query((r[0] / dpr + ox) / k - 1, (r[1] / dpr + oy) / k - 1, (r[2] / dpr + ox) / k + 1, (r[3] / dpr + oy) / k + 1)) if (!(hide && hide.has(s))) near.add(s);
    Ink.brief = x.n > MANY; for (const s of rs.length > 1 ? [...near].sort((a, b) => a._o - b._o) : near) Ink.stroke(c2, s, k); Ink.brief = false;
    c2.restore(); return rs;
  },
  // bring a layer up to date → the pixels that changed, or null (too much changed: draw it all again)
  catchUp(c, ink, x, hide) {
    const ents = x.since(c.v); if (!ents) return null; let rs = []; const c2 = c.c2;
    if (c.hide === hide && ents.every(e => e.add)) { c2.setTransform(c.dpr, 0, 0, c.dpr, -c.ox * c.dpr, -c.oy * c.dpr); for (const e of ents) { Ink.stroke(c2, e.add, c.k); rs.push([Math.floor((e.bb.x * c.k - c.ox) * c.dpr) - 4, Math.floor((e.bb.y * c.k - c.oy) * c.dpr) - 4, Math.ceil(((e.bb.x + e.bb.w) * c.k - c.ox) * c.dpr) + 4, Math.ceil(((e.bb.y + e.bb.h) * c.k - c.oy) * c.dpr) + 4]); } }
    else { const bbs = x.boxes(ents); if (c.hide !== hide) for (const h of [c.hide, hide]) if (h) for (const s of h) if (s._ib) bbs.push(s._ib); rs = Ink.patch(c2, c, ink, x, bbs, hide); }
    c.v = x.v; c.hide = hide; return rs;
  },
  // low-latency 2D context (Chrome/Edge draw it straight to the screen; other browsers ignore the hint)
  ctx(cv) { if (!cv._c) { let c = null; try { c = cv.getContext('2d', { desynchronized: true }); } catch (e) {} cv._c = c || cv.getContext('2d'); } return cv._c; },
  // a big page is drawn in small slices between frames, and not while the pen is down: writing never waits for it
  runJob(box, all) {
    const j = box._job; if (!j || j.wait) return; if (state.inkActive && !all) { clearTimeout(j.t); j.t = setTimeout(() => { if (box._job === j) Ink.runJob(box); }, 40); return; }
    const { x, cache: c, list } = j, t0 = performance.now(); Ink.brief = x.n > MANY;
    const X0 = c.ox / c.k, Y0 = c.oy / c.k, X1 = (c.ox + c.pw / c.dpr) / c.k, Y1 = (c.oy + c.ph / c.dpr) / c.k;
    while (j.i < list.length) { const s = list[j.i++]; if (x.upto < x.n) x.step(); const b = s._ib; if (!(c.hide && c.hide.has(s)) && (!b || (b.x <= X1 && b.y <= Y1 && b.x + b.w >= X0 && b.y + b.h >= Y0))) Ink.stroke(c.c2, s, c.k); if (!all && (j.i & 7) === 0 && performance.now() - t0 > 6) break; }
    Ink.brief = false;
    if (j.i < list.length) { if (j.show && t0 > (j.next || 0)) { const t = performance.now(); Ink.showJob(box, j); const u = performance.now(); j.next = u + Math.max(150, 12 * (u - t)); } soon(() => { if (box._job === j) Ink.runJob(box); }); return; }
    if (box._cache && box._cache !== c) box._cache.cv.width = 0; box._cache = c; box._job = null; box._reg = j.reg; // free the old bitmap at once (iPad Safari caps canvas memory)
    if (!all) { const ctl = Object.values(Ink.ctl).find(y => y && y.box === box); if (ctl) ctl.repaint(); else Ink.paint(box, j.ink, j.o); }
  },
  // a page opened for the first time fills in while it is being drawn
  showJob(box, j) {
    const cv = box.querySelector('canvas'), c = j.cache; if (!cv) return; if (cv._key !== c.base) Ink.fitCanvas(box, cv, c, j.reg);
    const ctx = Ink.ctx(cv); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(c.cv, 0, 0); ctx.setTransform(c.dpr, 0, 0, c.dpr, -c.ox * c.dpr, -c.oy * c.dpr);
    Ink.patchJob(ctx, j, c.v);
  },
  // what was written or rubbed out since change v, on a page whose layer is not ready yet
  patchJob(ctx, j, v) {
    const ents = j.x.since(v) || [], c = j.cache; if (ents.every(e => e.add)) for (const e of ents) Ink.stroke(ctx, e.add, c.k); else Ink.patch(ctx, c, j.ink, j.x, j.x.boxes(ents), c.hide); j.sv = j.x.v;
  },
  fitCanvas(box, cv, c, reg) { Object.assign(cv.style, { left: c.ox + 'px', top: c.oy + 'px', width: reg.rw + 'px', height: reg.rh + 'px' }); if (cv.width !== c.pw) cv.width = c.pw; if (cv.height !== c.ph) cv.height = c.ph; cv._key = c.base; box._reg = reg; },
  cancelJob(box) { const j = box && box._job; if (j) { clearTimeout(j.t); j.cache.cv.width = 0; box._job = null; } },
  // pen down while a zoomed page is still being drawn sharp: the old picture, stretched, takes the ink until then
  holdJob(box) {
    const j = box && box._job, cv = box && box.querySelector('canvas'); if (!j || !cv || cv._key === j.cache.base) return; const c = j.cache, old = box._cache;
    Ink.fitCanvas(box, cv, c, j.reg); const ctx = Ink.ctx(cv); ctx.setTransform(c.dpr, 0, 0, c.dpr, -c.ox * c.dpr, -c.oy * c.dpr); Ink.bg(ctx, j.ink, c.cssW, c.cssH, c.k, c.edit);
    if (old && old.cv.width) { const f = c.cssW / old.cssW; ctx.drawImage(old.cv, old.ox * f, old.oy * f, old.pw / old.dpr * f, old.ph / old.dpr * f); } else j.show = true; j.sv = j.x.v;
  },
  // a full page scrolled far away keeps a small picture file of itself, so coming back does not draw every stroke again
  keepPic(box) { const c = box._cache; if (!c || c.hide || !c.cv.width || c.x.n < 1500 || (c.x.pic && c.x.pic.base === c.base && c.x.pic.v === c.v) || !c.cv.toBlob) return; const p = { base: c.base, v: c.v }; try { c.cv.toBlob(f => { if (f) { p.file = f; c.x.pic = p; } }, 'image/png'); } catch (e) {} },
  // while zooming: stretch the existing picture (instant), redraw it sharp once the zooming pauses
  quickScale(ctl, cssW) {
    const box = ctl && ctl.box; if (!box || !box.isConnected) return; const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b);
    cssW = cssW || box.clientWidth; const k = cssW / VW(ink), h = VH(ink) * k; box.style.height = h + 'px';
    const cv = box.querySelector('canvas'); const r0 = box._reg; if (cv) { if (r0) { const f = cssW / r0.cssW; Object.assign(cv.style, { left: r0.ox * f + 'px', top: r0.oy * f + 'px', width: r0.rw * f + 'px', height: r0.rh * f + 'px' }); } else { cv.style.width = cssW + 'px'; cv.style.height = h + 'px'; } }
    if (box._tl) box._tl.stretch(cssW);
    clearTimeout(ctl._qz); ctl._qz = setTimeout(() => { ctl._qz = 0; ctl.repaint(); }, 170);
  },
  flushScale(ctl) { if (ctl && ctl._qz) { clearTimeout(ctl._qz); ctl._qz = 0; ctl.repaint(); } },
  scroller(box) { return box.closest('.scrpad') || $('scroll'); },
  // which part of the board to draw: everything for normal sizes; for a big board the visible area plus ¾ of a screen around it
  region(box, cssW, cssH) {
    const all = { ox: 0, oy: 0, rw: cssW, rh: cssH, cssW, cssH };
    if (cssW * cssH < 1.6e6) return all;
    const prev = box._reg; if (box.style.transform && prev && prev.cssW === cssW) return prev;
    const sc = Ink.scroller(box); const r = box.getBoundingClientRect(), v = sc.getBoundingClientRect();
    const vx0 = Math.max(0, Math.max(v.left, 0) - r.left), vy0 = Math.max(0, Math.max(v.top, 0) - r.top), vx1 = Math.min(cssW, Math.min(v.right, innerWidth) - r.left), vy1 = Math.min(cssH, Math.min(v.bottom, innerHeight) - r.top);
    if (vx1 <= vx0 || vy1 <= vy0) return prev && prev.cssW === cssW && prev.cssH === cssH ? prev : all;
    if (prev && prev.cssW === cssW && prev.cssH === cssH && vx0 >= prev.ox && vy0 >= prev.oy && vx1 <= prev.ox + prev.rw && vy1 <= prev.oy + prev.rh) return prev; // still covered: keep it
    const mx = (vx1 - vx0) * 0.4 + 40, my = (vy1 - vy0) * 0.4 + 40;
    const ox = Math.max(0, Math.floor(vx0 - mx)), oy = Math.max(0, Math.floor(vy0 - my)); const x1 = Math.min(cssW, Math.ceil(vx1 + mx)), y1 = Math.min(cssH, Math.ceil(vy1 + my));
    return { ox, oy, rw: x1 - ox, rh: y1 - oy, cssW, cssH };
  },
  // scrolling a big board past the drawn area: draw the newly visible part
  onScroll() {
    for (const c of Object.values(Ink.ctl)) { const box = c && c.box; const r = box && box._reg; if (!r || !box.isConnected || (r.rw >= r.cssW && r.rh >= r.cssH)) continue;
      const nr = Ink.region(box, r.cssW, r.cssH); if (nr !== r) c.repaint(); }
  },
  paint(box, ink, o) {
    if (!box) return; if (box.tagName === 'CANVAS') box = box.closest('.drawbox') || box.parentElement;
    if (!box.isConnected) { requestAnimationFrame(() => { if (box.isConnected) Ink.paint(box, ink, o); }); return; }
    o = o || {}; ink = ink || {};
    const W0 = VW(ink), H0 = VH(ink);
    const cssW = box.clientWidth || (box.parentElement && box.parentElement.clientWidth) || 700;
    const k = cssW / W0, cssH = H0 * k; let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    box.style.height = cssH + 'px'; box._k = k;
    const cv = box.querySelector('canvas');
    if (cv && (box._vis === false || (box._vis === undefined && inkFarOff(box)))) { if (box._tl) box._tl.close(); Ink.cancelJob(box); Ink.keepPic(box); cv._key = ''; Object.assign(cv.style, { left: '0px', top: '0px', width: cssW + 'px', height: cssH + 'px' }); if (cv.width > 1) { cv.width = 1; cv.height = 1; } if (box._cache) box._cache.cv.width = 0; box._cache = null; box._reg = null; box._stale = true; }
    else if (cv && o.ctl && Ink.tlPaint(box, ink, o.ctl, cv, cssW, cssH, k, dpr)) { if (o.part) return; }
    else if (cv) {
      // a big board (zoomed scratch paper, zoomed page) only draws the part you can see plus a margin, so redraws and zoom stay fast
      const reg = Ink.region(box, cssW, cssH); const { ox, oy, rw, rh } = reg;
      if (rw * dpr > 3000) dpr = Math.max(1, 3000 / rw); if (rw * rh * dpr * dpr > 4.5e6) dpr = Math.max(rw * rh > 4.5e6 ? 0.7 : 1, Math.sqrt(4.5e6 / (rw * rh)));
      const pw = Math.round(rw * dpr), ph = Math.round(rh * dpr);
      const x = Ink.ix(ink), hide = o.hide && o.hide.size ? o.hide : null, sel = o.ctl ? o.ctl.sel : null; Ink.settle(x); if (o.ctl && !sel.size) x.loose = null;
      const base = [pw, ph, k.toFixed(5), ink.bg || 'plain', !!o.ctl, ox, oy, cssH.toFixed(1), ink.img ? ink.img + (Ink.imgFor(ink.img).ok ? '+' : '-') : '', Ink.picKey(ink)].join('/');
      let cache = box._cache, rs = null, job = box._job;
      if (cache && cache.x === x && cache.base === base) rs = Ink.catchUp(cache, ink, x, hide);
      if (!rs) {
        if (!job || job.x !== x || job.cache.base !== base || !x.since(job.cache.v)) {
          Ink.cancelJob(box); const c = { cv: document.createElement('canvas'), x, v: x.v, hide, base, dpr, ox, oy, pw, ph, k, cssW, cssH, edit: !!o.ctl }; c.cv.width = pw; c.cv.height = ph; c.c2 = c.cv.getContext('2d'); c.c2.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
          Ink.bg(c.c2, ink, cssW, cssH, k, !!o.ctl);
          const part = rw < cssW || rh < cssH; job = box._job = { x, cache: c, ink, o: { ctl: o.ctl }, reg, i: 0, sv: x.v, list: part && x.upto === x.n ? x.query(ox / k, oy / k, (ox + rw) / k, (oy + rh) / k) : x.S.slice() };
          job.show = !cv._key; const pic = x.pic;
          if (pic && pic.base === base && x.since(pic.v) && !hide && self.createImageBitmap) { job.wait = true; const go = (im) => { if (box._job !== job) return; job.wait = false; if (im) { c.c2.setTransform(1, 0, 0, 1, 0, 0); c.c2.drawImage(im, 0, 0); c.c2.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); c.v = pic.v; job.list = []; } Ink.runJob(box); }; createImageBitmap(pic.file).then(go, () => go(null)); }
          Ink.runJob(box, x.n <= 350 || o.now || ((hide || (sel && sel.size)) && x.n < MANY));
        }
        job = box._job; if (!job) { cache = box._cache; rs = cache && cache.x === x && cache.base === base ? Ink.catchUp(cache, ink, x, hide) || [] : null; if (!rs) return; o = Object.assign({}, o, { part: false }); }
      }
      if (job) { // still being drawn: keep showing the old picture, or the part that is ready
        if (cv._key === base) { if (job.sv !== x.v) Ink.patchJob(Ink.ctx(cv), job, job.sv); }
        else if (job.show) Ink.showJob(box, job);
        else { const r0 = box._reg; if (r0 && r0.cssW !== cssW) { const f = cssW / r0.cssW; Object.assign(cv.style, { left: r0.ox * f + 'px', top: r0.oy * f + 'px', width: r0.rw * f + 'px', height: r0.rh * f + 'px' }); } }
      } else {
        const same = cv._key === base && cv.width === pw && cv.height === ph && !cv._over && !(sel && sel.size) && !hide; Ink.fitCanvas(box, cv, cache, reg); const ctx = Ink.ctx(cv); ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (same && o.part) { // just the places that changed (the stroke you lifted the pen from, what the eraser touched)
          for (const r of rs) { const x0 = Math.max(0, r[0]), y0 = Math.max(0, r[1]), w = Math.min(pw, r[2]) - x0, h = Math.min(ph, r[3]) - y0; if (w > 0 && h > 0) ctx.drawImage(cache.cv, x0, y0, w, h, x0, y0, w, h); }
          ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); return;
        }
        ctx.globalCompositeOperation = 'copy'; ctx.drawImage(cache.cv, 0, 0); ctx.globalCompositeOperation = 'source-over';
        ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); cv._over = !!(hide || (sel && sel.size));
        if (hide) for (const st of hide) Ink.stroke(ctx, st, k);
        if (sel && sel.size) { ctx.save(); ctx.globalAlpha = 0.18; for (const it of sel) if (!it.id) { const sp = Object.assign({}, it, { c: '#2F5D8A', w: (it.w || 2) + 7 }); Ink.stroke(ctx, sp, k, sPts(it)); } ctx.restore(); }
      }
    }
    const svg = box.querySelector('svg.dsvg');
    if (svg) {
      svg.setAttribute('viewBox', '0 0 ' + W0 + ' ' + H0);
      svg.innerHTML = Ink.svgInner(ink, o);
      Ink.fitLabels(svg, ink);
    }
  },
  // text boxes: how tall the text came out; labels longer than their box get smaller. true: a height changed
  fitLabels(root, ink) {
    let grew = false; for (const d of root.querySelectorAll('.dl-t[data-sid]')) { const s = (ink.shapes || []).find(x => x.id === d.dataset.sid); if (s && s._h !== d.offsetHeight + 4) { s._h = d.offsetHeight + 4; grew = true; } }
    // a label longer than its box: shrink the text until it fits (down to 60%)
    for (const d of root.querySelectorAll('.dl-b')) { const H = parseFloat(d.style.height), W = parseFloat(d.style.width); let fs = parseFloat(d.style.fontSize); if (!H || !fs) continue; const f0 = fs;
      d.style.height = 'auto'; let ch = d.offsetHeight; if (!ch) { d.style.height = H + 'px'; continue; }
      while ((ch > H + 1 || d.scrollWidth > W + 1) && fs > f0 * 0.6) { fs *= 0.92; d.style.fontSize = fs + 'px'; ch = d.offsetHeight; }
      d.style.height = H + 'px'; }
    return grew;
  },
  // ---- the page in tldraw's hands (js/tlpage.js): the canvas shows only the paper, tldraw everything on it. false: not (yet), draw it here
  tlPaint(box, ink, ctl, cv, cssW, cssH, k, dpr) {
    const many = ink.strokes.length > TL.most; if (!ctl.tlOn || !TL.usable() || many) { if (box._tl) { box._tl.close(); cv._key = ''; } box.classList.remove('tl'); return false; }
    const t = box._tl || TL.attach(box, ctl.tlOn); if (!t.ok) { box.classList.remove('tl'); return false; }
    Ink.settle(Ink.ix(ink)); if (!ctl.sel.size) Ink.ix(ink).loose = null;
    const reg = Ink.region(box, cssW, cssH), { ox, oy, rw, rh } = reg; if (rw * dpr > 3000) dpr = Math.max(1, 3000 / rw); if (rw * rh * dpr * dpr > 4.5e6) dpr = Math.max(0.7, Math.sqrt(4.5e6 / (rw * rh)));
    const c = { ox, oy, pw: Math.round(rw * dpr), ph: Math.round(rh * dpr), cssW, cssH, base: ['paper', rw, rh, ox, oy, dpr, k.toFixed(5), ink.bg || 'plain', cssH.toFixed(1), ink.img ? ink.img + (Ink.imgFor(ink.img).ok ? '+' : '-') : ''].join('/') };
    if (cv._key !== c.base) { Ink.cancelJob(box); if (box._cache) { box._cache.cv.width = 0; box._cache = null; } Ink.fitCanvas(box, cv, c, reg); const x = Ink.ctx(cv); x.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); Ink.bg(x, ink, cssW, cssH, k, true, true); }
    box.classList.add('tl'); box.classList.toggle('tlmul', !!ink.img && ink.strokes.some(s => s.t === 'hl')); t.sync(ink, k, ctl.sel); t.api.tool(ctl.tlTool());
    if (ink.shapes.some(s => s.txt || s.cells)) { cancelAnimationFrame(t.fit); t.fit = requestAnimationFrame(() => { t.fit = requestAnimationFrame(() => { if (Ink.fitLabels(t.el, ink) && box._tl === t) t.sync(ink, k, ctl.sel); }); }); }
    return true;
  },
  // a line as points, to press on it
  linePoints(s, map) { const p = Ink._lp || (Ink._lp = document.createElementNS('http://www.w3.org/2000/svg', 'path')); p.setAttribute('d', Ink.lineGeo(s, map).d); const L = p.getTotalLength(), n = s.style ? 24 : 1; return Array.from({ length: n + 1 }, (_, i) => { const q = p.getPointAtLength(L * i / n); return [q.x, q.y]; }); },
  async png(ink, scale, opts) {
    opts = opts || {};
    const W0 = ink.w || 1000, H0 = ink.h || 420; const k = scale || 1.6;
    if (ink.img) await Ink.imgFor(ink.img).p; for (const s of Ink.pics(ink)) await Ink.imgFor(s.img).p;
    const cv = document.createElement('canvas'); cv.width = W0 * k; cv.height = H0 * k;
    const ctx = cv.getContext('2d'); Ink.bg(ctx, Object.assign({}, ink, { bg: opts.keepBg ? ink.bg : 'plain' }), cv.width, cv.height, k, false);
    Ink.brief = (ink.strokes || []).length > MANY; for (const s of ink.strokes || []) Ink.stroke(ctx, s, k); Ink.brief = false;
    const map = Ink.shapeMap(ink);
    for (const s of ink.shapes || []) {
      ctx.save(); ctx.strokeStyle = s.c || '#1B2430'; ctx.lineWidth = (s.sw || 3) * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.fillStyle = tint(s.c, 0.12);
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.lineWidth = s.sw || 3;
      if (s.t === 'tbl') { Ink.tblFix(s); ctx.strokeRect(s.x, s.y, s.w, s.h); for (let i = 1; i < s.rows; i++) { ctx.beginPath(); ctx.moveTo(s.x, s.y + i * s.h / s.rows); ctx.lineTo(s.x + s.w, s.y + i * s.h / s.rows); ctx.stroke(); } for (let j = 1; j < s.cols; j++) { ctx.beginPath(); ctx.moveTo(s.x + j * s.w / s.cols, s.y); ctx.lineTo(s.x + j * s.w / s.cols, s.y + s.h); ctx.stroke(); }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1B2430'; ctx.font = Math.round((s.fs || 20) * k) + 'px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) { const t = plain(s.cells[i][j] || ''); if (!t) continue; const r = Ink.cellRect(s, i, j); ctx.fillText(t.slice(0, 60), (r.x + r.w / 2) * k, (r.y + r.h / 2) * k, (r.w - 6) * k); }
        ctx.restore(); continue; }
      const geo = SHP[s.t] ? shpGeo(s) : null;
      if (geo) geo.d.forEach((d, i) => { const pth = new Path2D(d); if (i === 0 && s.fill && !geo.open) ctx.fill(pth); ctx.stroke(pth); });
      if (LINEY.has(s.t)) { const L = Ink.lineGeo(s, map); ctx.stroke(new Path2D(L.d)); const head = (from, to) => { const hp = Ink.headPath(from, to, s.sw || 3); ctx.beginPath(); ctx.moveTo(hp[0][0], hp[0][1]); ctx.lineTo(hp[1][0], hp[1][1]); ctx.lineTo(hp[2][0], hp[2][1]); ctx.stroke(); }; if (s.t === 'arrow') { head(L.endFrom, L.b); if (s.both) head(L.startFrom, L.a); } }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (s.txt) { ctx.fillStyle = s.t === 'text' ? (s.c || '#1B2430') : '#1B2430'; ctx.font = Math.round((s.fs || 22) * k) + 'px Georgia, serif'; const t = plain(s.txt).slice(0, 80); const b = BOXY.has(s.t) ? Ink.boxOf(s) : null;
        if (b) { const r = Ink.textRect(s); const fs = (s.fs || 22) * k, lh = fs * 1.3, W = Math.max(20, r.w * k); const lines = []; for (const para of plain(s.txt).split('\n')) { let cur = ''; for (const w of para.split(/\s+/)) { const tryL = cur ? cur + ' ' + w : w; if (cur && ctx.measureText(tryL).width > W) { lines.push(cur); cur = w; } else cur = tryL; } lines.push(cur); }
          ctx.textAlign = s.t === 'text' ? 'left' : 'center'; ctx.textBaseline = 'top'; const y0 = s.t === 'text' ? (r.y + 4) * k : (r.y + r.h / 2) * k - lines.length * lh / 2; lines.forEach((l, i) => ctx.fillText(l, (s.t === 'text' ? r.x : r.x + r.w / 2) * k, y0 + i * lh, W)); }
        else { const L = Ink.lineGeo(s, map); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(t, L.mid[0] * k, (L.mid[1] - 6) * k); } }
      ctx.restore();
    }
    if (opts.canvas) return cv;
    return await new Promise(r => cv.toBlob(r, 'image/png'));
  },
  // ---- LaTeX: TikZ picture (text in shapes becomes real LaTeX)
  tikz(ink, conv) {
    const W = ink.w || 1000; const map = Ink.shapeMap(ink); let y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9;
    const grow = (b) => { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.h); };
    for (const s of ink.strokes || []) grow(Ink.bboxOf(s, ink)); for (const s of ink.shapes || []) grow(Ink.bboxOf(s, ink));
    if (x1 < x0) return '';
    const f = (0.9 / W); const n = (v) => (Math.round(v * 10) / 10).toString();
    const cols = {}; const col = (c) => { const key = (c || '#1B2430').replace('#', '').toUpperCase(); if (!cols[key]) cols[key] = 'inkc' + Object.keys(cols).length; return cols[key]; };
    const lw = (w) => (w * 0.39).toFixed(2) + 'pt';
    let body = '';
    for (const s of ink.strokes || []) {
      const p = sPts(s); const pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1]]);
      const simp = Ink.rdp(pts, 1.2); if (!simp.length) continue;
      if (simp.length === 1) { body += '\\fill[' + col(s.c) + '] (' + n(simp[0][0]) + ',' + n(simp[0][1]) + ') circle (' + lw((s.w || 2) / 2) + ');\n'; continue; }
      body += '\\draw[' + col(s.c) + ',line width=' + lw(s.w || 2) + ',line cap=round,line join=round' + (s.t === 'hl' ? ',opacity=.3' : '') + '] plot[smooth,tension=.5] coordinates {' + simp.map(q => '(' + n(q[0]) + ',' + n(q[1]) + ')').join(' ') + '};\n';
    }
    const lab = (s) => conv(s.txt || '');
    for (const s of ink.shapes || []) {
      const c = col(s.c); const st = c + ',line width=' + lw(s.sw || 3) + (s.fill ? ',fill=' + c + '!12' : '');
      const tw = (w) => 'text width=' + (Math.max(20, w - 12) * f).toFixed(3) + '\\linewidth';
      if (s.t === 'tbl') { Ink.tblFix(s); body += '\\draw[' + st + '] (' + n(s.x) + ',' + n(s.y) + ') rectangle (' + n(s.x + s.w) + ',' + n(s.y + s.h) + ');\n';
        for (let i = 1; i < s.rows; i++) body += '\\draw[' + c + ',line width=' + lw((s.sw || 3) * 0.6) + '] (' + n(s.x) + ',' + n(s.y + i * s.h / s.rows) + ') -- (' + n(s.x + s.w) + ',' + n(s.y + i * s.h / s.rows) + ');\n';
        for (let j = 1; j < s.cols; j++) body += '\\draw[' + c + ',line width=' + lw((s.sw || 3) * 0.6) + '] (' + n(s.x + j * s.w / s.cols) + ',' + n(s.y) + ') -- (' + n(s.x + j * s.w / s.cols) + ',' + n(s.y + s.h) + ');\n';
        for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) { const t = s.cells[i][j]; if (!t) continue; const r = Ink.cellRect(s, i, j); body += '\\node[' + tw(r.w) + ',align=center,font=\\footnotesize] at (' + n(r.x + r.w / 2) + ',' + n(r.y + r.h / 2) + ') {' + conv(t) + '};\n'; }
        continue; }
      const geo = SHP[s.t] ? shpGeo(s) : null;
      if (geo) { if (s.t === 'frame' || s.t === 'donut') body += '\\draw[' + st + ',even odd rule,line join=round] ' + geo.d.map(d => pathTikz(d, n)).join(' ') + ';\n'; else geo.d.forEach((d, i) => { body += '\\draw[' + (i === 0 && !geo.open ? st : c + ',line width=' + lw(s.sw || 3)) + ',line join=round,line cap=round] ' + pathTikz(d, n) + ';\n'; }); }
      if (LINEY.has(s.t)) { const L = Ink.lineGeo(s, map); body += '\\draw[' + c + ',line width=' + lw(s.sw || 3) + (s.t === 'arrow' ? (s.both ? ',{Stealth}-{Stealth}' : ',-{Stealth}') : '') + (s.dash ? ',dashed' : '') + ',line join=round] ' + pathTikz(L.d, n) + ';\n';
        if (s.txt) body += '\\node[fill=white,inner sep=1pt,font=\\footnotesize,text=' + c + '] at (' + n(L.mid[0]) + ',' + n(L.mid[1]) + ') {' + lab(s) + '};\n'; }
      if (s.txt && BOXY.has(s.t) && s.t !== 'text') { const r = Ink.textRect(s); body += '\\node[' + tw(r.w + 12) + ',align=center,font=\\footnotesize] at (' + n(r.x + r.w / 2) + ',' + n(r.y + r.h / 2) + ') {' + lab(s) + '};\n'; }
      if (s.t === 'text' && s.txt) body += '\\node[anchor=north west,inner sep=0pt,' + tw(s.w + 12) + ',align=left,font=\\footnotesize,text=' + c + '] at (' + n(s.x) + ',' + n(s.y) + ') {' + lab(s) + '};\n';
    }
    const defs = Object.entries(cols).map(([hex, name]) => '\\definecolor{' + name + '}{HTML}{' + hex + '}').join('');
    return '{' + defs + '\\begin{tikzpicture}[x=' + f.toFixed(6) + '\\linewidth,y=-' + f.toFixed(6) + '\\linewidth]\n' + body + '\\end{tikzpicture}}';
  },
  rdp(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; for (let i = a + 1; i < b; i++) { const d = Ink.segDist(pts[i], pts[a], pts[b]); if (d > md) { md = d; mi = i; } } if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
    return pts.filter((_, i) => keep[i]);
  },
  // ---- shape recognition: hold the pen still for a moment at the end of a stroke
  recognize(p) {
    const n = p.length / 3; if (n < 6) return null; const sh = Geo.shape(p); if (sh) return sh;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, L = 0;
    for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); if (i) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]); }
    const W = x1 - x0, H = y1 - y0; const M = Math.max(W, H); if (M < 24) return null;
    const a = [p[0], p[1]], b = [p[p.length - 3], p[p.length - 2]]; const d0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let dev = 0; for (let i = 0; i < p.length; i += 3) dev = Math.max(dev, Ink.segDist([p[i], p[i + 1]], a, b));
    if (d0 > 0.75 * L && dev < 0.08 * d0 + 4) { if (d0 < 120) return null; return { t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; }
    if (d0 < 0.3 * M && L > 1.8 * M && M >= 60) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, ra = Math.max(4, W / 2), rb = Math.max(4, H / 2); let eE = 0, rE = 0;
      for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; eE += Math.abs(Math.hypot((x - cx) / ra, (y - cy) / rb) - 1); rE += Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(y - y0), Math.abs(y - y1)) / Math.min(ra, rb); }
      eE /= n; rE /= n;
      if (Math.min(eE, rE) > 0.3) return null;
      return { t: rE < eE ? 'rect' : 'ellipse', x: x0, y: y0, w: W, h: H };
    }
    return null;
  },
  // mode: whole strokes; part = only what is under the eraser; hl = highlighter only, the writing under it stays
  // ch = { rm: [], add: new Set() } collects the strokes gone and the pieces left of them
  erase(ink, q, r, ch, mode) {
    r = r || 10; const x = Ink.ix(ink); let hit = false;
    if (mode !== 'part') { const gone = x.query(q[0] - r, q[1] - r, q[0] + r, q[1] + r).filter(s => (mode !== 'hl' || s.t === 'hl') && Ink.hitStroke(s, q[0], q[1], r)); hit = gone.length > 0; x.removeAll(gone); if (ch) for (const s of gone) ch.rm.push(s); }
    else for (const s of x.query(q[0] - r, q[1] - r, q[0] + r, q[1] + r)) {
      const l = Geo.cut(sPts(s), q[0], q[1], r + (s.w || 2) / 4); if (!l) continue;
      hit = true; const i = x.remove(s); if (ch && !ch.add.delete(s)) ch.rm.push(s);
      l.forEach((p, j) => { const n = {}; for (const k in s) if (k[0] !== '_' && k !== 'z' && k !== 'p') n[k] = s[k]; setPts(n, p); x.insert(i + j, n); if (ch) ch.add.add(n); });
    }
    return mode === 'hl' || !ink.shapes.length ? hit : Ink.eraseShapes(ink, q, r) || hit;
  },
  eraseShapes(ink, q, r) {
    const before = ink.shapes.length, map = Ink.shapeMap(ink);
    ink.shapes = ink.shapes.filter(s => s.t === 'img' || !(s.t !== 'text' || !s.txt ? Ink.hitShapeEdge(s, q[0], q[1], r, map) : Ink.hitShape(s, q[0], q[1], 0, map)));
    const gone = new Set(Object.keys(map).filter(id => !ink.shapes.find(s => s.id === id)));
    if (gone.size) for (const s of ink.shapes) { if (gone.has(s.a1)) Ink.unbind(s, 1, map); if (gone.has(s.a2)) Ink.unbind(s, 2, map); }
    return before !== ink.shapes.length;
  },
  hitShapeEdge(s, x, y, r, map) {
    if (LINEY.has(s.t)) return Ink.hitShape(s, x, y, r, map);
    const b = Ink.boxOf(s); const inO = x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r; const inI = x > b.x + r && x < b.x + b.w - r && y > b.y + r && y < b.y + b.h - r;
    return inO && (!inI || s.t === 'text');
  },
  unbind(s, which, map) { const [a, b] = Ink.ends(s, map); if (which === 1) { s.x1 = a[0]; s.y1 = a[1]; delete s.a1; delete s.f1; } else { s.x2 = b[0]; s.y2 = b[1]; delete s.a2; delete s.f2; } },
  boxAt(ink, x, y, not, pad) { const e = pad == null ? 6 : pad; const sh = ink.shapes || []; for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s === not || !BOXY.has(s.t)) continue; const b = Ink.boxOf(s); if (x >= b.x - e && x <= b.x + b.w + e && y >= b.y - e && y <= b.y + b.h + e) return s; } return null; },
  sizeWarn(b) { if (b._warned || Store.mode === 'db') return; /* big drawings are stored in chunks: no size limit */ const k = b.ink || {}; const ns = (k.strokes || []).length, last = SZN.get(b) || 0; if (ns - last < 25 && ns >= last) return; SZN.set(b, ns); let n = 2000 + 220 * (k.shapes || []).length; for (const st of k.strokes || []) n += (st.z ? st.z.length : (st.p ? st.p.length * 4 : 0)) + 56; if (n > 200000 && !b._warned) { b._warned = true; toast(b.type === 'page' ? 'This page is getting very full — continue on a new page.' : 'This drawing is getting large — add another drawing block for more.'); } },
  // ---- html
  boxHtml(b, cls) { return '<div class="drawbox ' + (cls || '') + '" data-ink="' + esc(b.id) + '" data-tool="' + esc(Ink.tool) + '"><canvas></canvas><svg class="dsvg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg></div>'; },
  lastPut: lsGet('nb.lastPut') || lsGet('nb.lastShape') || 'rect',
  lineIcon(t) { const d = { line: 'M3 17 L17 3', arrow: 'M3 17 L16 4 M9 4 L16 4 L16 11', dbl: 'M4 16 L16 4 M10 4 L16 4 L16 10 M4 10 L4 16 L10 16', curve: 'M3 17 C3 8 9 4 16 4 M11 2 L16 4 L13 9', elbow: 'M3 16 L10 16 L10 4 L16 4 M13 1.5 L16 4 L13 6.5' }[t]; return '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; },
  // the same row everywhere (handwriting pages, scratch paper, drawings in a note): what you write with, what you put in, how it looks
  IC: (() => { const i = d => '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; return {
    select: i('<path d="M5 3.5 15.5 10l-4.6 1.2L8.6 16z"/>'), lasso: i('<path d="M10 3c5 0 8 2.5 7 6-1 3.5-6 4-9.5 3C4 11 2 9 3 6.5 4 4 7 3 10 3Z" stroke-dasharray="2.6 2.400"/><path d="M7 12c-1 2 0 4 2 5"/>'), pen: i('<path d="m13 3.5 3.5 3.5L7.5 16H4v-3.5z"/><path d="m11 5.5 3.5 3.5"/>'),
    hl: i('<path d="M6 12 12 3.5l4 3L10 15z" fill="var(--ihl,#FFE45C)"/><path d="M6 12 4.5 16.5 10 15"/>'), erase: i('<path d="m11.5 4 4.5 4.5-7 7H6.5l-3-3z"/><path d="m7.5 8 4.5 4.5M9 15.5h7"/>'), text: i('<path d="M4.5 5V4h11v1M10 4v12M8 16h4"/>'), tbl: i('<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8h14M3 12h14M8 4v12"/>'), pic: i('<rect x="3" y="4" width="14" height="12" rx="1.5"/><circle cx="7" cy="8" r="1.3"/><path d="m4 15 4.5-4.5 2.5 2.5 2-2 3.5 3.5"/>'), scrub: i('<path d="M3 13 6 6l2.5 8L11 6l2.5 8L17 6"/>'), rubwhole: i('<path d="M3 13c3-8 5-8 7-3s4 4 7-3" stroke-dasharray="1.5 2.6"/>'), rubpart: i('<path d="M3 13c1.3-3.5 2.5-5.5 3.7-5.8M13.3 11.8c1.3-.6 2.5-2.3 3.7-4.8"/><circle cx="10" cy="10" r="2.6" stroke-width="1"/>'), rubhl: i('<path d="M3.5 10h13" stroke="var(--ihl,#FFE45C)" stroke-width="7" stroke-dasharray="4 3"/><path d="M4 12.5 6.5 7 9 12.5M5 11h3M12 7v5.5h3"/>'), cbox: i('<path d="M4 4.5h12v9H9.5L6 16.5v-3H4z"/>') }; })(),
  // tldraw's own icons (vendor/tldraw/LICENSE.md); the lasso, which it does not have, is drawn to match
  TLIC: (() => { const i = d => '<svg viewBox="0 0 30 30" width="18" height="18" fill="none" aria-hidden="true">' + d + '</svg>'; return {
    pen: i('<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m4.636 23.182 1.599-3.73a.5.5 0 0 1 .106-.157L22.636 3 27 7.364 10.705 23.659a.5.5 0 0 1-.157.106l-3.73 1.599m-2.182-2.182L3 27l3.818-1.636m-2.182-2.182 2.182 2.182"/><path fill="currentColor" d="m3 27 1.714-4L7 25.286z"/>'),
    hl: i('<path fill="var(--ihl,transparent)" d="m13.1 25.1 13.6-14.7a2 2 0 0 0 0-2.8l-3.3-3.2a2 2 0 0 0-2.8-.1L6 17.900z"/><path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m13.102 25.123 13.593-14.711a2 2 0 0 0-.055-2.771l-3.275-3.276a2 2 0 0 0-2.777-.05L5.983 17.919m7.118 7.205-7.118-7.206m7.118 7.206c-.5-.167-1.8-.586-3-.586s-2.5 1-3 1.5m-1.118-8.12c.167.5.619 1.92.619 3.12s-1 2.5-1.5 3m2 2-1-1-1-1m2 2-1 1L2 27.14l3.103-3.103"/><path fill="currentColor" d="m2 26 2-2 2 2-1 1z"/>'),
    erase: i('<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="m6.736 13.66-3.43 3.43a2 2 0 0 0 0 2.828l5.304 5.304a5 5 0 0 0 7.071 0l1.308-1.308M6.736 13.66 17.854 2.543l10.253 10.253L16.99 23.914M6.736 13.66 16.99 23.914"/>'),
    text: i('<path fill="currentColor" d="M11.509 24a1 1 0 1 0 0 2zm7 2a1 1 0 1 0 0-2zM7 5V4a1 1 0 0 0-1 1zm16 0h1a1 1 0 0 0-1-1zm-1 4a1 1 0 1 0 2 0zM6 9a1 1 0 0 0 2 0zm10 15.5v-19h-2v19zM11.509 26h7v-2h-7zM7 6h16V4H7zm17 3V5h-2v4zM8 9V5H6v4z"/>'),
    select: i('<path stroke="currentColor" stroke-linejoin="round" stroke-width="2" d="m17.072 28.713 4.245-1.935-4.415-9.701 8.037-.355L7.123 1.287v23.55l5.525-5.826z"/>'),
    pic: i('<path fill="currentColor" fill-rule="evenodd" d="M15 7.398a3.602 3.602 0 1 0 0 7.204 3.602 3.602 0 0 0 0-7.204M13.398 11a1.602 1.602 0 1 1 3.204 0 1.602 1.602 0 0 1-3.204 0" clip-rule="evenodd"/><path fill="currentColor" fill-rule="evenodd" d="M4.5 2h21A2.5 2.5 0 0 1 28 4.5v21a2.5 2.5 0 0 1-2.5 2.5h-21A2.5 2.5 0 0 1 2 25.5v-21A2.5 2.5 0 0 1 4.5 2M26 4.5v14.086l-3.293-3.293a1 1 0 0 0-1.414 0l-5.543 5.543-7.019-7.518a1 1 0 0 0-1.438-.025L4 16.586V4.5a.5.5 0 0 1 .5-.5h21a.5.5 0 0 1 .5.5m-22 21v-6.086l3.975-3.975 7.014 7.513L17.747 26H4.5a.5.5 0 0 1-.5-.5m21.5.5h-5.055l-3.34-3.69L22 17.414l4 4V25.5a.5.5 0 0 1-.5.5" clip-rule="evenodd"/>'),
    cbox: i('<path stroke="currentColor" stroke-linejoin="round" stroke-width="2" d="M8 3C5.79 3 3 4.79 3 7v10c0 2.21 2.79 4 5 4h8l6 6v-6c2.21 0 5-1.79 5-4V7a4 4 0 0 0-4-4z" transform="matrix(-1 0 0 1 30 0)"/>'),
    undo: i('<path fill="currentColor" fill-rule="evenodd" d="M9.707 4.293a1 1 0 0 1 0 1.414L7.414 8H18a9 9 0 1 1 0 18h-8a1 1 0 1 1 0-2h8a7 7 0 1 0 0-14H7.414l2.293 2.293a1 1 0 0 1-1.414 1.414l-4-4a1 1 0 0 1 0-1.414l4-4a1 1 0 0 1 1.414 0" clip-rule="evenodd"/>'),
    redo: i('<path fill="currentColor" fill-rule="evenodd" d="M20.293 4.293a1 1 0 0 1 1.414 0l4 4a1 1 0 0 1 0 1.414l-4 4a1 1 0 0 1-1.414-1.414L22.586 10H12a7 7 0 1 0 0 14h8a1 1 0 1 1 0 2h-8a9 9 0 1 1 0-18h10.586l-2.293-2.293a1 1 0 0 1 0-1.414" clip-rule="evenodd"/>'),
    hand: i('<path stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M8.636 16.022c-.19-.723-.38-1.618-.78-2.95-.757-2.49-2.075-4.8-2.723-7.326-.425-1.81 1.12-3.643 3.046-2.969 2.949 1.036 3.868 6.109 4.283 8.678l.152.856c-.203-3.707-.469-6.126 0-9.172.463-2.89 4.888-2.825 5.254.038.189 2.079.19 4.154.19 6.242 0 .437 0 3.082.038 2.797.114-1.256.171-6.07.647-7.498 1.04-3.19 4.893-2.028 5.083.876.157 2.1-.062 4.29-.114 6.394 0 .076-.02.57.038.342.574-1.786.076-6.736 3.187-6.119 1.027.204 2.932 1.59 1.542 6.289-1.96 6.631-4.5 9.498-4.5 16.5h-14c0-5-6.61-8.82-8.5-12.598-.418-.799-.626-1.807-.36-2.53.438-1.123 1.254-1.713 2.568-1.58 2.142.206 3.008 2.032 4.949 3.73"/>'),
    lasso: i('<path stroke="currentColor" stroke-linecap="round" stroke-width="2" stroke-dasharray="3.500 3.700" d="M9 19.500C5.200 18.200 3 15.700 3 12.800 3 7.900 8.400 4 15 4s12 3.900 12 8.800-5.400 8.800-12 8.800c-1 0-2-.1-2.900-.3"/><path stroke="currentColor" stroke-linecap="round" stroke-width="2" d="M12 21.300a2.600 2.600 0 1 0-3.800 2.200c1.600.8 1.600 2.500.3 3.500"/>') }; })(),
  toolBtn(id, title) { return '<button class="btn ib' + (Ink.tool === id ? ' on' : '') + '" data-it="' + id + '" title="' + esc(title) + '" aria-label="' + esc(title.split(' (')[0]) + '">' + (Ink.TLIC[id] || Ink.IC[id]) + '</button>'; },
  putIcon() { const t = Ink.tool, last = Ink.lastPut; return { on: isPutTool(t), html: (isPutTool(t) ? putIcon(t) : putIcon(last)) + '<i class="car">▾</i>' }; },
  dotHtml() { const hl = Ink.tool === 'hl', d = 5 + INK_SIZES.indexOf(Ink.width()) * 4; if (Ink.tool === 'erase') return '<i class="inkdot rub" style="width:' + (Ink.rub.r + 3) + 'px;height:' + (Ink.rub.r + 3) + 'px"></i><i class="car">▾</i>'; return '<i class="inkdot" style="width:' + d + 'px;height:' + d + 'px;background:' + (hl ? Ink.hlColor : Ink.color) + '"></i><i class="car">▾</i>'; },
  swHtml(n) { const sw = (k, cls, l, cur, name) => l.map((c, i) => (n && i > 2 && k === 'hc') ? '' : '<button class="sw ' + cls + (cur === c ? ' on' : '') + '" data-' + k + '="' + c + '" style="--hc:' + c + ';background:' + c + '" title="' + name[i] + '" aria-label="' + name[i] + '"></button>').join('');
    return (n ? Ink.pens.map((p, i) => '<button class="sw inkc inkpen' + (Ink.pen === i ? ' on' : '') + '" data-pen="' + i + '" title="Pen ' + (i + 1) + ' · tap again to change its colour or thickness" aria-label="Pen ' + (i + 1) + '">' + Ink.penDot(p) + '</button>').join('') : sw('ic', 'inkc', INK_COLORS, Ink.color, ['Black', 'Grey', 'Blue', 'Red', 'Green', 'Purple', 'Orange'])) + sw('hc', 'hlc', HL_COLORS, Ink.hlColor, ['Yellow', 'Green', 'Pink', 'Blue', 'Orange']); },
  penDot(p) { const d = 5 + INK_SIZES.indexOf(p.w) * 4; return '<i style="width:' + d + 'px;height:' + d + 'px;background:' + esc(p.c) + '"></i>'; },
  toolsHtml() {
    const tb = Ink.toolBtn, put = Ink.putIcon();
    return tb('pen', 'Pen (P) · hold still at the end of a stroke to snap it to a line, arrow, box, circle, triangle or diamond') + tb('hl', 'Highlighter (H)') + tb('erase', 'Eraser (E) · tap again for its size and what it rubs out') + tb('lasso', 'Lasso (S) · circle ink to move, resize or recolour it') + tb('select', 'Select and move shapes (V)') +
      '<span class="vsep"></span>' + Ink.swHtml(1) + '<button class="btn ib drop" data-ia="look" title="Change the tool in use" aria-label="Change the tool in use" aria-haspopup="true">' + Ink.dotHtml() + '</button>' +
      '<span class="vsep"></span>' + tb('text', 'Text box (T) · or double-click anywhere') + '<button class="btn ib drop' + (put.on ? ' on' : '') + '" data-ia="shapes" title="Shapes, lines and tables" aria-label="Shapes, lines and tables" aria-haspopup="true">' + put.html + '</button>' +
      '<button class="btn ib" data-ia="pic" title="Add a picture · or paste or drop one" aria-label="Add a picture">' + Ink.TLIC.pic + '</button>' +
      '<button class="btn ib inkpaste" data-ia="paste" title="Paste what you copied (⌘V)"' + (Ink.clip ? '' : ' hidden') + '>Paste</button>' +
      (INK_TOUCH ? '<button class="btn ib fingr' + (Ink.penOnly ? '' : ' on') + '" data-ia="finger" aria-pressed="' + !Ink.penOnly + '" title="Draw with finger: when off, a finger scrolls and only the stylus (or mouse) draws" aria-label="Draw with finger">' + Ink.TLIC.hand + '</button>' : '');
  },
  // colour, thickness and fill, for the tool in use and for what's selected
  lookPop(a, bar, ctlFor) {
    const was = document.querySelector('.inkpop'); closePops(); if (was) return; const p = document.createElement('div'); p.className = 'pop inkpop'; p.dataset.tool = Ink.tool; const ctl = ctlFor(), sel = ctl && ctl.sel.size;
    p.innerHTML = '<div class="iprow">' + Ink.swHtml() + '</div><div class="iprow">' + INK_SIZES.map((v, i) => '<button class="btn ib' + (Ink.width() === v ? ' on' : '') + '" data-is="' + v + '" title="' + ['Extra thin', 'Thin', 'Medium', 'Thick'][i] + '" aria-label="' + ['Extra thin', 'Thin', 'Medium', 'Thick'][i] + '"><i class="dotw" style="width:' + (4 + i * 4) + 'px;height:' + (4 + i * 4) + 'px"></i></button>').join('') +
      '<span class="grow"></span><button class="btn ib' + (Ink.fill && !sel ? ' on' : '') + '" data-ia="fill" title="Fill shapes with a light tint">Fill shapes</button></div>' +
      (Ink.tool === 'hl' ? '' : '<div class="iprow"><button class="btn ib' + (Ink.scrub ? ' on' : '') + '" data-ia="scrub" aria-pressed="' + Ink.scrub + '" title="Scribble back and forth over writing to erase it">' + Ink.IC.scrub + ' Scribble to erase</button></div>');
    document.body.appendChild(p); Ink.popAt(p, a); p.addEventListener('click', e => { Ink.onBar(e, p, ctlFor); if (e.target.closest('[data-ic],[data-hc]')) p.remove(); });
  },
  // the eraser: what it rubs out, how wide it is, and whether the pen comes back after one use
  rubPop(a) {
    const was = document.querySelector('.inkpop'); closePops(); if (was) return; const p = document.createElement('div'); p.className = 'pop inkpop rubpop';
    const M = { whole: 'Whole strokes', part: 'Only what it touches', hl: 'Highlighter only' }, b = (k, v, on, t, h) => '<button class="btn ib' + (on ? ' on' : '') + '" data-' + k + '="' + v + '" aria-pressed="' + !!on + '" title="' + t + '" aria-label="' + t + '">' + h + '</button>';
    const draw = () => { const R0 = Ink.rub; p.innerHTML = '<div class="iprow">' + Object.keys(M).map(m => b('rm', m, R0.m === m, M[m], Ink.IC['rub' + m])).join('') + '<span class="vsep"></span>' + [5, 9, 18].map((r, i) => b('rr', r, R0.r === r, ['Small', 'Medium', 'Large'][i], '<i class="inkdot rub" style="width:' + (r + 3) + 'px;height:' + (r + 3) + 'px"></i>')).join('') + '</div><div class="iprow">' + b('rb', 1, R0.back, 'Back to the pen after erasing', Ink.IC.erase + ' → ' + Ink.IC.pen) + '</div>'; };
    draw(); document.body.appendChild(p); Ink.popAt(p, a);
    p.addEventListener('click', e => { const x = e.target.closest('button'), d = x && x.dataset; if (!d) return; if (d.rm) Ink.rub.m = d.rm; if (d.rr) Ink.rub.r = +d.rr; if (d.rb) Ink.rub.back = Ink.rub.back ? 0 : 1; lsSet('nb.eraser', JSON.stringify(Ink.rub)); draw(); Ink.syncBars(); });
  },
  popAt(p, a) {
    const r = a.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(window.innerWidth - p.offsetWidth - 8, r.left)) + 'px'; let y = r.bottom + 6; if (y + p.offsetHeight > window.innerHeight - 8) y = Math.max(8, r.top - p.offsetHeight - 6); p.style.top = y + 'px';
    p.addEventListener('mousedown', e => e.preventDefault());
    setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!p.contains(ev.target)) { if (!a.contains(ev.target)) p.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
  },
  // what you set once, in the ⋯ of a drawing or the scratch paper
  setupItems(ink, setBg) { return [{ head: 'Paper' }].concat([['plain', 'Blank'], ['lines', 'Lined'], ['grid', 'Grid']].map(([v, l]) => ({ html: l + ((ink.bg || 'plain') === v ? '<small>✓</small>' : ''), fn: () => setBg(v) })), [{ sep: true }, { html: 'Stylus only<small>' + (Ink.penOnly ? 'on' : 'off') + ' · a finger scrolls</small>', fn: () => { Ink.penOnly = !Ink.penOnly; lsSet('nb.penOnly', Ink.penOnly ? '1' : '0'); Ink.syncBars(); } }]); },
  // small toolbar that floats just above whatever is selected (no layout jumps)
  placeFloat(ctl, ink) {
    const fl = ctl.float; if (!fl) return;
    const items = [...ctl.sel]; if (!items.length || ctl.label) { fl.hidden = true; return; }
    const k = ctl.box._k || 1; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const it of items) { const b = Ink.bboxOf(it, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const hasLine = items.some(x => x.id && LINEY.has(x.t)), hasShape = items.some(x => x.id && x.t !== 'img'), hasTbl = items.length === 1 && items[0].t === 'tbl';
    const key = hasLine + '|' + hasShape + '|' + hasTbl;
    if (fl.dataset.key !== key) { fl.dataset.key = key; fl.innerHTML = (Ink.ext[ctl.id] ? '' : '<button data-ia="asksel" title="Ask or comment about this" aria-label="Ask or comment about this">' + Ink.IC.cbox + '</button>') + (hasLine ? '<button data-ia="style" title="Straight → curved → elbow">∿</button><button data-ia="head" title="Arrowheads: none → one end → both">→⇆</button><button data-ia="dash" title="Dashed">┄</button>' : '') + (hasShape ? '<button data-ia="fsm" title="Smaller text">A−</button><button data-ia="fsp" title="Larger text">A+</button><button data-ia="fill" title="Fill on / off">Fill</button>' : '') + (hasTbl ? '<button data-ia="trow+" title="Add a row">+Row</button><button data-ia="tcol+" title="Add a column">+Col</button><button data-ia="trow-" title="Remove the last row">−Row</button><button data-ia="tcol-" title="Remove the last column">−Col</button><button data-ia="thead" title="Header row on / off">Head</button>' : '') + '<button data-ia="copy" title="Copy (⌘C) — paste on any page with ⌘V or Paste">Copy</button><button data-ia="cut" title="Cut (⌘X)">Cut</button><button data-ia="dup" title="Duplicate (⌘D)">⧉</button><button data-ia="front" title="Bring to front">⤒</button><button data-ia="del" title="Delete (Del)">🗑</button>'; }
    fl.hidden = false;
    const W = ctl.box.clientWidth, H = ctl.box.clientHeight; const fw = fl.offsetWidth || 200, fh = fl.offsetHeight || 30;
    let top = y0 * k - fh - 10; if (top < 2) top = Math.min(H - fh - 2, y1 * k + 10);
    fl.style.left = Math.max(2, Math.min(W - fw - 2, (x0 + x1) / 2 * k - fw / 2)) + 'px'; fl.style.top = Math.max(2, top) + 'px';
  },
  shapePicker(anchor) {
    closePops();
    const p = document.createElement('div'); p.className = 'pop shpgrid';
    const cell = (k, l, ic) => '<button data-shp="' + k + '" title="' + esc(l) + '" aria-label="' + esc(l) + '"' + (Ink.tool === k ? ' class="on"' : '') + '>' + ic + '</button>';
    // one block of pictures, no headings; the names show on hover. Flowchart shapes that look like one already here are left out (old drawings still have them)
    p.innerHTML = Object.entries(LINE_TOOLS).map(([k, v]) => cell(k, v[0], Ink.lineIcon(k))).join('') + cell('tbl', 'Table', Ink.IC.tbl) +
      SHP_CATS.map(cat => Object.entries(SHP).filter(([k, v]) => v[1] === cat && !SHP_SAME.has(k)).map(([k, v]) => cell(k, v[0], shpIcon(k, 18))).join('')).join('');
    document.body.appendChild(p); Ink.popAt(p, anchor);
    p.addEventListener('click', e => { const b = e.target.closest('[data-shp]'); if (!b) return; Ink.lastPut = b.dataset.shp; lsSet('nb.lastPut', Ink.lastPut); Ink.setTool(Ink.lastPut); p.remove(); });
  },
  editorHtml(b) {
    const ink = Ink.data(b);
    return '<div class="ed inked"><div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="block">' + Ink.toolsHtml() + Ink.toolBtn('cbox', 'Comment on an area: drag a box around it') +
      '<span class="grow"></span><button class="btn ib" data-ia="setup" title="Paper and stylus" aria-label="Paper and stylus" aria-haspopup="true">⋯</button><button class="btn" data-ia="ai" title="Type out the handwriting, or tidy the sketch into a clean diagram">Convert ▾</button><button class="btn go" data-ia="done">Done</button></div>' +
      // the toolbar floats above the drawing and the caption sits where it always is, so nothing jumps when you click in
      '<figure class="inkfig edfig"><div class="dwrap">' + Ink.boxHtml(b, 'edit') + '<div class="dgrow" title="Drag to make the drawing taller or shorter"></div></div><figcaption><b>' + esc(((state.nums[b.id] || {}).label) || 'Figure') + '.</b> <span class="rt ip-cap" contenteditable="true" spellcheck="true" data-field="cap" data-single="1" data-ph="Add a caption (optional, math works)">' + RT.html(ink.cap || '') + '</span></figcaption></figure></div>';
  },
  syncBars() {
    document.querySelectorAll('.inkbar,.inkpop').forEach(bar => {
      bar.querySelectorAll('[data-it]').forEach(x => x.classList.toggle('on', x.dataset.it === Ink.tool));
      bar.querySelectorAll('[data-ic]').forEach(x => x.classList.toggle('on', x.dataset.ic === Ink.color));
      bar.querySelectorAll('[data-hc]').forEach(x => x.classList.toggle('on', x.dataset.hc === Ink.hlColor)); bar.dataset.tool = Ink.tool;
      const pb = bar.querySelector('[data-ia="paste"]'); if (pb) pb.hidden = !Ink.clip;
      bar.querySelectorAll('[data-is]').forEach(x => x.classList.toggle('on', +x.dataset.is === Ink.width()));
      bar.querySelectorAll('[data-pen]').forEach(x => { const i = +x.dataset.pen; x.classList.toggle('on', i === Ink.pen); x.innerHTML = Ink.penDot(Ink.pens[i]); });
      bar.querySelectorAll('[data-ia="scrub"]').forEach(x => { x.classList.toggle('on', Ink.scrub); x.setAttribute('aria-pressed', String(Ink.scrub)); });
      const f = bar.querySelector('[data-ia="fill"]'); if (f) f.classList.toggle('on', Ink.fill);
      bar.querySelectorAll('[data-ia="finger"]').forEach(x => { x.classList.toggle('on', !Ink.penOnly); x.setAttribute('aria-pressed', String(!Ink.penOnly)); }); bar.querySelectorAll('input[data-ia="penonly"]').forEach(x => { x.checked = Ink.penOnly; }); bar.querySelectorAll('input[data-ia="snap"]').forEach(x => { x.checked = Ink.snapPages; });
      const sb = bar.querySelector('[data-ia="shapes"]'); if (sb) { const put = Ink.putIcon(); sb.classList.toggle('on', put.on); sb.innerHTML = put.html; }
      const lk = bar.querySelector('[data-ia="look"]'); if (lk) lk.innerHTML = Ink.dotHtml(); bar.style.setProperty('--ihl', Ink.hlColor);
    });
  },
  // ---- interaction
  wire(el, id, mode) {
    const box = el.querySelector('.drawbox'); if (!box) return null;
    const B = () => inkB(id);
    const I = () => Ink.data(B());
    const ctl = { id, box, mode, sel: new Set(), temp: null, marquee: null, label: null,
      repaint() { const b = B(); if (!b) return; if (!box.isConnected) { if (!ctl._raf) ctl._raf = requestAnimationFrame(() => { ctl._raf = 0; if (box.isConnected) ctl.repaint(); }); return; } const ink = Ink.data(b); for (const it of [...ctl.sel]) if (it.id ? !ink.shapes.includes(it) : Ink.ix(ink).at(it) < 0) ctl.sel.delete(it); Ink.paint(box, ink, { ctl, hide: ctl.hide }); Ink.placeFloat(ctl, ink); },
      // only what changed in the strokes, in the next frame
      repaintPart() { if (ctl._rs || ctl._rp) return; ctl._rp = requestAnimationFrame(() => { ctl._rp = 0; const b = B(); if (!b || !box.isConnected || ctl._rs) return; Ink.paint(box, Ink.data(b), { ctl, hide: ctl.hide, part: true }); }); },
      repaintSoon() { if (ctl._rs) return; ctl._rs = requestAnimationFrame(() => { ctl._rs = 0; ctl.repaint(); }); },
      save(label, before) { const b = B(); if (!b) return; if (Ink.ext[id]) { if (b._save) b._save(); return; } Store.saveBlock(state.docId, b, 1500); if (before) record(label, before, [id]); Ink.sizeWarn(b); }
    };
    Ink.ctl[id] = ctl; box.tabIndex = 0; box.dataset.tool = Ink.tool;
    const fl = document.createElement('div'); fl.className = 'inkfloat'; fl.hidden = true; box.appendChild(fl); ctl.float = fl;
    fl.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); });
    fl.addEventListener('click', e => { Ink.active = ctl; Ink.onBar(e, fl, () => ctl); });
    ctl.repaint();
    const bar = mode === 'block' ? el.querySelector('.inkbar') : null;
    if (bar) {
      bar.addEventListener('mousedown', e => { if (!e.target.closest('select,input')) e.preventDefault(); });
      bar.addEventListener('click', e => { Ink.active = ctl; Ink.onBar(e, bar, () => ctl); });
    }
    let act = null, lastTap = { t: 0, x: -99, y: -99 }, lastDot = null;
    // a thin overlay canvas shows the tip of the stroke right under the pen, using the browser's predicted pen positions
    // the window, the notes list or the comments changed the width: ink and paper follow in the same frame
    if (window.ResizeObserver) new ResizeObserver(() => { const w = box.clientWidth, r = box._reg; if (w && r && Math.abs(r.cssW - w) > 0.5 && !box.style.transform) Ink.quickScale(ctl, w); }).observe(box);
    box.addEventListener('pointerdown', () => { Ink.flushScale(ctl); Ink.holdJob(box); }, true);
    pencilGuard(box, () => !['select', 'lasso', 'cbox', 'text'].includes(Ink.tool), t => !!t.closest('.dlabel-wrap,.inkfloat,.cbk'), penTally);
    // two fingers = pinch / scroll, never ink: a second finger cancels whatever the first one started (and its half-drawn line)
    const fingers = new Set();
    box.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || Ink.palm(e)) return; fingers.add(e.pointerId); if (fingers.size >= 2) { box._pinch = true; if (act) ctl.cancel(); } }, true);
    const lift = e => { if (e.pointerType !== 'touch') return; fingers.delete(e.pointerId); if (!fingers.size) box._pinch = false; };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => box.addEventListener(t, lift, true));
    // the stroke being drawn has its own canvas on top (one for all pages), drawn whole each time: always one smooth line, up to the pen
    const live = () => {
      const c = Ink.liveCv || (Ink.liveCv = document.createElement('canvas')), cv = box.querySelector('canvas:not(.livecv)'), r = box._reg || { ox: 0, oy: 0, rw: box.clientWidth }; c.className = 'livecv'; if (c.parentNode !== box) box.appendChild(c);
      const d = Math.min(cv.width / r.rw, 2.5), W = Math.round(r.rw * d), H = Math.round((r.rh || box.clientHeight) * d); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } else if (c._r) liveClear();
      Object.assign(c.style, { left: r.ox + 'px', top: r.oy + 'px', width: r.rw + 'px', height: H / d + 'px', mixBlendMode: act.s.t === 'hl' ? 'multiply' : '' }); c._d = d; c._o = r; c._r = null; return c; };
    const liveClear = () => { const c = Ink.liveCv, r = c && c._r; if (!r) return; const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(...r); c._r = null; };
    const liveDraw = () => {
      const s = act.s, k = box._k || 1, c = act.cv || (act.cv = live()), x = c.getContext('2d'), d = c._d, p = act.in.line(), m = s.w * k * 1.2 + 3; liveClear();
      const b = act.bb || (act.bb = [1e9, 1e9, -1e9, -1e9, 0]), put = i => { const X = p[i] * k, Y = p[i + 1] * k; if (X < b[0]) b[0] = X; if (Y < b[1]) b[1] = Y; if (X > b[2]) b[2] = X; if (Y > b[3]) b[3] = Y; }; for (; b[4] < act.in.p.length; b[4] += 3) put(b[4]); put(p.length - 3);
      x.setTransform(d, 0, 0, d, -c._o.ox * d, -c._o.oy * d); Ink.stroke(x, s, k, p); c._r = [(b[0] - m - c._o.ox) * d, (b[1] - m - c._o.oy) * d, (b[2] - b[0] + 2 * m) * d, (b[3] - b[1] + 2 * m) * d];
    };
    // Chrome/Edge (Windows): the system draws the last bit of ink to the pen tip itself, ahead of the page
    const presenter = () => { if (box._presAsk) return box._pres; box._presAsk = true; try { if (navigator.ink && navigator.ink.requestPresenter) navigator.ink.requestPresenter({ presentationArea: box.querySelector('canvas') }).then(pr => { box._pres = pr; }, () => {}); } catch (er) {} return null; };
    // add the new pen positions to the stroke; true: the pen moved on, it is not being held still
    const strokeMove = (e) => {
      const rc = act.rc || (act.rc = box.getBoundingClientRect()), kk = rc.width / VW(I()), evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null, q = act.in, was = q.pen;
      for (const ev of evs && evs.length ? evs : [e]) q.add((ev.clientX - rc.left) / kk, (ev.clientY - rc.top) / kk, ev.pressure ? ev.pressure * 100 : q.pr, ev.timeStamp);
      return Math.hypot(q.pen[0] - was[0], q.pen[1] - was[1]) > 2.5;
    };
    const delegate = (e) => { const pres = box._pres, s = act.s; if (!pres || s.t !== 'pen') return; try { pres.updateInkTrailStartPoint(e, { color: s.c, diameter: Math.max(1, s.w * (box._k || 1) * (0.38 + act.in.pr / 100 * 1.24)) }); } catch (er) {} };
    const P = (e) => { const r = box.getBoundingClientRect(); const k = r.width / VW(I()); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k, Math.round((e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5) * 100)]; };
    const add = (s) => { I().shapes.push(s); return s; };
    const handleAt = (q) => { const k = box._k || 1; if (ctl.sel.size !== 1) return null; const it = [...ctl.sel][0]; const hs = Ink.handles(it, I()); for (let i = 0; i < hs.length; i++) if (Math.abs(hs[i][0] - q[0]) < 9 / k && Math.abs(hs[i][1] - q[1]) < 9 / k) return { it, i }; return null; };
    const geom = (it) => it.id ? JSON.parse(JSON.stringify({ x: it.x, y: it.y, w: it.w, h: it.h, x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2 })) : sPts(it).slice();
    const moveTo = (it, g, dx, dy, final) => {
      if (it.id) { if (BOXY.has(it.t)) { it.x = g.x + dx; it.y = g.y + dy; } else { if (!it.a1) { it.x1 = g.x1 + dx; it.y1 = g.y1 + dy; } if (!it.a2) { it.x2 = g.x2 + dx; it.y2 = g.y2 + dy; } } return; }
      const a = g.map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v); if (final) setPts(it, a); else { if (it.p) it.p = a; else it._p = a; delete it._bb; }
    };
    const scaleTo = (it, g, ox, oy, sx, sy, final) => {
      if (it.id) { if (BOXY.has(it.t)) { it.x = ox + (g.x - ox) * sx; it.y = oy + (g.y - oy) * sy; it.w = Math.max(4, g.w * sx); it.h = it.t === 'text' ? g.h : Math.max(4, g.h * sy); } else { if (!it.a1) { it.x1 = ox + (g.x1 - ox) * sx; it.y1 = oy + (g.y1 - oy) * sy; } if (!it.a2) { it.x2 = ox + (g.x2 - ox) * sx; it.y2 = oy + (g.y2 - oy) * sy; } } return; }
      const a = g.map((v, i) => i % 3 === 0 ? Math.round((ox + (v - ox) * sx) * 10) / 10 : i % 3 === 1 ? Math.round((oy + (v - oy) * sy) * 10) / 10 : v); if (final) setPts(it, a); else { if (it.p) it.p = a; else it._p = a; delete it._bb; }
    };
    const inBox = (q, g, pad) => g && q[0] >= g.x - pad && q[0] <= g.x + g.w + pad && q[1] >= g.y - pad && q[1] <= g.y + g.h + pad;
    ctl.cancel = () => { if (!act) return; if (act.k === 'tl') { const a = act; act = null; state.inkActive = false; clearTimeout(a.hold); const t = tl(); if (t) { t.stop(); t.press('pointerup', a.e); ctl.repaint(); } return; } if (act.k === 'stroke') { act = null; state.inkActive = false; liveClear(); ctl.temp = null; ctl.repaint(); } else end(null); };
    // an area always lies around what its comment is about. begin: the room there is on each side of it; fit: the same room around where it is now
    const areas = () => { const b = B(), ink = b && b.ink; return !ink || ink.img || Ink.ext[id] ? [] : (b.comments || []).filter(c => c.region && !(c.more || []).length).map(c => { const of = aboutOf(c, ink), q = boxOfAll(of, ink), r = c.region; return { cid: c.id, of, pad: [q[0] - r.x, q[1] - r.y, r.x + r.w - q[2], r.y + r.h - q[3]].map(v => Math.max(4, v)) }; }).filter(a => a.of.length); };
    const fit = (items, done) => { const b = B(), on = new Set(items); for (const a of ctl.areas || []) { if (!a.of.some(s => on.has(s))) continue; const c = (b.comments || []).find(x => x.id === a.cid); if (!c) continue;
      const q = boxOfAll(a.of, b.ink), x = Math.round(q[0] - a.pad[0]), y = Math.round(q[1] - a.pad[1]), n = c.region = { x, y, w: Math.round(q[2] + a.pad[2]) - x, h: Math.round(q[3] + a.pad[3]) - y }, d = box.querySelector('.cbox[data-cid="' + a.cid + '"]'), W = b.ink.w || 1000, H = b.ink.h || 420; if (done) keepAbout(c, a.of);
      if (d) Object.assign(d.style, { left: n.x / W * 100 + '%', top: n.y / H * 100 + '%', width: n.w / W * 100 + '%', height: n.h / H * 100 + '%' }); } };
    const begin = () => { const m = snap([id]); ctl.areas = areas(); return m; }, shapesText = (ink) => JSON.stringify(Scratch.clean(ink.shapes)), rubbed = (ink) => { if (ink.shapes.length || act.sh) ctl.repaintSoon(); else ctl.repaintPart(); };
    // typing in a shape happens right inside it (like Google Drawings): no box, same font, centred where the text will sit
    const editLabel = (s, before, initial) => {
      if (s.t === 'img') return;
      if (ctl.label) commitLabel();
      ctl.sel = new Set([s]); s._editing = true; ctl.repaint(); Ink.syncBars();
      const k = box._k || 1; const map = Ink.shapeMap(I());
      const wrap = document.createElement('div'); wrap.className = 'dlabel-wrap ' + (s.t === 'text' ? 't' : LINEY.has(s.t) ? 'a' : 'b');
      if (s.t === 'tbl') { Ink.tblFix(s); s._cell = s._cell || [0, 0]; }
      const ed = RT.make(s.t === 'tbl' ? (s.cells[s._cell[0]][s._cell[1]] || '') : (s.txt || ''), { ph: s.t === 'text' ? 'Text' : '', cls: 'dlabel-ed' });
      let r;
      if (s.t === 'tbl') { const c0 = Ink.cellRect(s, s._cell[0], s._cell[1]); r = { x: c0.x + 4, y: c0.y + 2, w: c0.w - 8, h: c0.h - 4 }; }
      else if (LINEY.has(s.t)) { const g = Ink.lineGeo(s, map); r = { x: g.mid[0] - 150, y: g.mid[1] - 18, w: 300, h: 36 }; }
      else r = s.t === 'text' ? { x: s.x, y: s.y, w: s.w, h: 0 } : Ink.textRect(s);
      Object.assign(wrap.style, { left: (r.x * k) + 'px', top: (r.y * k) + 'px', width: (r.w * k) + 'px', height: r.h ? (r.h * k) + 'px' : 'auto' });
      Object.assign(ed.style, { fontSize: ((LINEY.has(s.t) ? 0.9 : 1) * (s.fs || (s.t === 'tbl' ? 20 : 22)) * k) + 'px', color: s.t === 'text' || LINEY.has(s.t) ? (s.c || '#1B2430') : '#1B2430' });
      wrap.appendChild(ed); box.appendChild(wrap); ctl.label = { s, ed, wrap, before: before || begin() };
      ed.focus({ preventScroll: true }); RT.setSel(ed, ed.value.length); if (initial) RT.insert(ed, initial);
      ed.addEventListener('keydown', ev => { ev.stopPropagation();
        if (s.t === 'tbl' && (ev.key === 'Tab' || (ev.key === 'Enter' && !ev.shiftKey))) { ev.preventDefault(); const b0 = ctl.label && ctl.label.before; commitLabel(true); let [i, j] = s._cell; if (ev.key === 'Tab') { j += ev.shiftKey ? -1 : 1; if (j >= s.cols) { j = 0; i++; } if (j < 0) { j = s.cols - 1; i--; } } else i++; if (i >= 0 && i < s.rows) { s._cell = [i, j]; editLabel(s, b0); } else { ctl.repaint(); ctl.save('table', b0); } return; }
        if (ev.key === 'Escape' || ((ev.key === 'Enter') && !ev.shiftKey && s.t !== 'text') || (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); commitLabel(); box.focus({ preventScroll: true }); } });
      ed.addEventListener('focusout', () => { setTimeout(() => { if (ctl.label && ctl.label.ed === ed && !wrap.contains(document.activeElement)) commitLabel(); }, 120); });
    };
    const commitLabel = (keepOpen) => {
      const Lb = ctl.label; if (!Lb) return; ctl.label = null;
      const s = Lb.s; if (s.t === 'tbl') { Ink.tblFix(s); const [ci, cj] = s._cell || [0, 0]; s.cells[ci][cj] = Lb.ed.value.trim(); if (!keepOpen) { ctl.sel = new Set([s]); ctl.cs = { s, a: [ci, cj], b: [ci, cj] }; } } else s.txt = Lb.ed.value.trim(); delete s._editing; Lb.wrap.remove();
      if (keepOpen === true) return;
      const ink = I(); if (s.t === 'text' && !s.txt) { ink.shapes = ink.shapes.filter(x => x !== s); ctl.sel.delete(s); }
      ctl.repaint(); ctl.save('text in drawing', Lb.before);
    };
    ctl.commitLabel = commitLabel; ctl.editLabel = editLabel;
    const armHold = () => { clearTimeout(act.hold); act.hold = setTimeout(() => { if (!act || act.k !== 'stroke' || act.snap) return; const r = Ink.recognize(act.in.raw); if (!r) return; act.snap = Object.assign(Ink.newShape(r.t, 0, 0), r, { c: act.s.c, sw: Math.max(2, act.s.w) }); ctl.temp = act.snap; liveClear(); ctl.repaint(); }, 800); };
    const undoHere = () => { if (Ink.ext[id]) Scratch.undo(-1); else undo(); };
    const snapOn = () => mode !== 'page' || Ink.snapPages;
    box.addEventListener('pointerdown', e => {
      if (Ink.palm(e)) { e.preventDefault(); return; } // the hand resting on the screen while you write
      if (box._pinch && e.pointerType === 'touch') return;
      if (e.target.closest('.dlabel-wrap,.inkfloat')) return;
      if (ctl.label) commitLabel();
      if (e.pointerType === 'pen') { Ink.notePen(); if (act && act.pt === 'touch') ctl.cancel(); else if (act && (act.k === 'stroke' || act.k === 'tl')) end(null); } // (a stroke whose end never came is kept) the pen takes over from a hand that landed first
      if (Ink.penOnly && e.pointerType === 'touch') { act = { k: 'pan', x: e.clientX, y: e.clientY }; return; } // stylus only: a finger scrolls, never draws
      if (e.button === 2 && e.pointerType === 'touch') return;
      e.preventDefault(); if (document.activeElement !== box) box.focus({ preventScroll: true }); if (e.pointerType === 'pen') { penTally.pen++; const g = getSelection(); if (g && !g.isCollapsed) g.removeAllRanges(); }
      try { box.setPointerCapture(e.pointerId); } catch (er) {}
      Ink.active = ctl; state.inkActive = true;
      const q = P(e), ink = I(), k = box._k || 1;
      const txtShape = (x, y) => { const s = Ink.newShape('text', x, y); if (/^scratch-/.test(id) && 22 * k < 16) s.fs = Math.min(80, Math.round(16 / k)); return s; }; // scratch paper: new text is 16px on screen at the current zoom, not 22 board units (~7px)
      // pen barrel button (Surface Pen etc. reports it as the right button) or right-drag = lasso, whatever tool is active
      const barrel = e.button === 2 || ((e.buttons & 2) && !(e.buttons & 32));
      let tool = (e.buttons & 32) || e.button === 5 ? 'erase' : barrel ? 'lasso' : Ink.tool;
      if (!barrel && ctl._tmpSel && ctl.sel.size && tool !== 'erase' && !['select', 'lasso'].includes(tool)) {
        // after a barrel-button lasso, the pen tip moves / resizes the selection; touching elsewhere goes back to writing
        const gb = Ink.groupBox(ctl, ink) || (ctl.sel.size === 1 ? (() => { const bb = Ink.bboxOf([...ctl.sel][0], ink); return { x: bb.x - 6 / k, y: bb.y - 6 / k, w: bb.w + 12 / k, h: bb.h + 12 / k }; })() : null);
        const onH = gb && Ink.groupHandles(gb).some(p => Math.abs(p[0] - q[0]) < 10 / k && Math.abs(p[1] - q[1]) < 10 / k);
        if (gb && (onH || (q[0] >= gb.x && q[0] <= gb.x + gb.w && q[1] >= gb.y && q[1] <= gb.y + gb.h)) || handleAt(q)) tool = 'lasso';
        else { ctl.sel.clear(); ctl._tmpSel = false; ctl.repaint(); Ink.syncBars(); }
      }
      const t = performance.now(); const dbl = (e.pointerType !== 'pen' || (lastDot && t - lastDot.t < 400)) && t - lastTap.t < 400 && Math.hypot(q[0] - lastTap.x, q[1] - lastTap.y) < 16 / k; lastTap = { t, x: q[0], y: q[1] };
      if (dbl && tool !== 'erase' && (tool === 'pen' || tool === 'hl')) {
        const h = Ink.hit(ink, q[0], q[1], 8 / k, true);
        if (h || e.pointerType === 'mouse') {
          if (lastDot && t - lastDot.t < 600) { Ink.ix(ink).remove(lastDot.s); lastDot = null; }
          act = null; state.inkActive = false;
          if (h) editLabel(Ink.aimCell(h.s, q)); else { const before = begin(); const sh = add(txtShape(q[0] - 6, q[1] - 16)); editLabel(sh, before); }
          return;
        }
      }
      if (dbl && !['pen', 'hl', 'erase'].includes(tool)) { act = null; state.inkActive = false; const h = Ink.hit(ink, q[0], q[1], 6 / k, true); if (h) editLabel(Ink.aimCell(h.s, q)); else { const before = begin(); const s = add(txtShape(q[0] - 6, q[1] - 16)); editLabel(s, before); } return; }
      if (tool === 'cbox') { act = { k: 'cbox', x0: q[0], y0: q[1] }; ctl.marquee = [q[0], q[1], q[0], q[1]]; ctl.repaint(); return; }
      if (tool === 'erase') { act = { k: 'erase', sh: ink.shapes.length ? shapesText(ink) : '', ch: { rm: [], add: new Set() }, last: q }; if (Ink.tool !== 'erase') { box.style.cursor = INK_CUR.css('erase', k, true); box._curKey = ''; } if (Ink.erase(ink, q, Ink.rub.r / k, act.ch, Ink.rub.m)) rubbed(ink); return; }
      if (tl() && (tool === 'pen' || tool === 'hl')) { if (ctl.sel.size) { ctl.sel.clear(); ctl.repaint(); Ink.syncBars(); } pass(e, q); if (tool === 'pen' && snapOn()) holdTl(); return; }
      if (tool === 'pen' || tool === 'hl') { if (tool === 'pen' && e.pointerType === 'pen') presenter(); act = { k: 'stroke', pid: e.pointerId, before: null, s: { t: tool, c: tool === 'hl' ? Ink.hlColor : Ink.color, w: tool === 'hl' ? HL_W[Ink.hlSize] || 18 : Ink.size, q: 4 } }; act.in = new InkLine.Smooth(q[0], q[1], q[2], e.timeStamp, box._k || 1, e.pointerType === 'pen' && e.pressure > 0); act.s.p = act.in.p; liveDraw(); if (tool === 'pen' && snapOn()) armHold(); return; }
      if (tool === 'text') { const before = begin(); const s = add(txtShape(q[0], q[1] - 16)); Ink.setTool('select'); act = null; state.inkActive = false; editLabel(s, before); return; }
      if (SHAPE_TOOLS.has(tool)) { const s = Ink.newShape(tool, q[0], q[1]); if (LINEY.has(s.t)) { const hb = Ink.boxAt(ink, q[0], q[1], null, 12); if (hb) Ink.bindEnd(s, 1, hb, q[0], q[1]); } act = { k: 'shape', before: begin(), s, x0: q[0], y0: q[1], pt: e.pointerType }; ctl.temp = s; ctl.repaint(); return; }
      if (tl() && (tool === 'select' || (ctl.sel.size && !barrel && nearSel(q, k)))) { // tldraw selects, moves and resizes; the ends of a line and the cells of a table are pulled and picked here
        const one = ctl.sel.size === 1 ? [...ctl.sel][0] : null; if (!(one && ((LINEY.has(one.t) && handleAt(q)) || (one.t === 'tbl' && Ink.inTblInside(one, q, k))))) { pass(e, q); return; } }
      // select / lasso: corner of a group box → scale; inside the selection → move it
      const gb = Ink.groupBox(ctl, ink);
      if (gb) { const ci = Ink.groupHandles(gb).findIndex(p => Math.abs(p[0] - q[0]) < 10 / k && Math.abs(p[1] - q[1]) < 10 / k);
        if (ci >= 0) { const opp = Ink.groupHandles(gb)[(ci + 2) % 4]; const cor = Ink.groupHandles(gb)[ci]; const items = [...ctl.sel]; act = { k: 'scale', before: begin(), items, g: items.map(geom), opp, cor, fs: items.map(x => x.fs) }; ctl.hide = new Set(items.filter(x => !x.id)); return; }
        if (inBox(q, gb, 2 / k) && !e.shiftKey) { const items = [...ctl.sel]; const map = Ink.shapeMap(ink); const ids = new Set(items.filter(x => x.id).map(x => x.id)); for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); } act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false }; ctl.hide = new Set(items.filter(x => !x.id)); ctl.repaint(); return; } }
      if (tool === 'lasso') { const hd0 = handleAt(q); if (hd0) { const it = hd0.it; act = { k: 'resize', before: begin(), it, i: hd0.i, g: geom(it), q0: q }; return; } { const hh = Ink.hit(ink, q[0], q[1], 6 / k); const hit0 = hh && (hh.s || hh.st); if (hit0 && ctl.sel.has(hit0) && !barrel) { const items = [...ctl.sel]; { const map = Ink.shapeMap(ink); const ids = new Set(items.filter(x => x.id).map(x => x.id)); for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); } } act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false }; ctl.hide = new Set(items.filter(x => !x.id)); ctl.repaint(); return; } } if (!e.shiftKey) ctl.sel.clear(); act = { k: 'lasso', barrel }; ctl.lasso = [q[0], q[1]]; ctl.repaint(); Ink.syncBars(); return; }
      // select tool
      const hd = handleAt(q);
      if (hd) { const it = hd.it; act = { k: 'resize', before: begin(), it, i: hd.i, g: geom(it), q0: q }; if (LINEY.has(it.t) && hd.i < 2) { const map = Ink.shapeMap(ink); Ink.unbind(it, hd.i + 1, map); } return; }
      { const one = ctl.sel.size === 1 ? [...ctl.sel][0] : null;
        if (one && one.t === 'tbl' && Ink.inTblInside(one, q, k)) { const c = Ink.cellAt(one, q[0], q[1]); const cs = Ink.cellSel(ctl);
          if (e.shiftKey && cs) cs.b = c; else ctl.cs = { s: one, a: c, b: c }; act = { k: 'cells' }; ctl.repaint(); Ink.syncBars(); return; } }
      const h = Ink.hit(ink, q[0], q[1], 6 / k);
      if (h) {
        const it = h.s || h.st; if (!ctl.sel.has(it) || it.t !== 'tbl') ctl.cs = null;
        if (e.shiftKey) { if (ctl.sel.has(it)) ctl.sel.delete(it); else ctl.sel.add(it); } else if (!ctl.sel.has(it)) ctl.sel = new Set([it]);
        const map = Ink.shapeMap(ink); const ids = new Set([...ctl.sel].filter(x => x.id).map(x => x.id));
        const items = [...ctl.sel]; for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); }
        act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false, cell: it.t === 'tbl' && items.length === 1 && Ink.inTblInside(it, q, k) ? Ink.cellAt(it, q[0], q[1]) : null }; ctl.hide = new Set(items.filter(x => !x.id));
        ctl.repaint(); Ink.syncBars(); return;
      }
      if (!e.shiftKey) { ctl.sel.clear(); ctl.cs = null; }
      act = { k: 'marquee', x0: q[0], y0: q[1] }; ctl.marquee = [q[0], q[1], q[0], q[1]]; ctl.repaint(); Ink.syncBars();
    });
    box.addEventListener('pointerdown', e => { if (act && act.pid == null) act.pid = e.pointerId; if (act && !act.pt) act.pt = e.pointerType; });
    box.addEventListener('pointermove', e => {
      if (!act || (act.pid != null && e.pointerId !== act.pid)) return;
      if (act.k === 'pan') { if (e.pointerType === 'touch') { const sc = box.closest('.scrpad') || $('scroll'); sc.scrollBy(act.x - e.clientX, act.y - e.clientY); act.x = e.clientX; act.y = e.clientY; } return; }
      if ((act.k === 'stroke' || act.k === 'tl') && e.pointerType === 'pen' && !e.buttons && !e.pressure) { end(null); return; } // (lifted, and the page was not told)
      if (act.k === 'stroke' && !act.snap) { const far = strokeMove(e); liveDraw(); delegate(e); if (far && act.s.t === 'pen' && snapOn()) armHold(); return; }
      const q = P(e); const ink = I(); const k = box._k || 1;
      if (act.k === 'tl') { act.e = e; if (e.getCoalescedEvents && !e.getCoalescedEvents().length) e.getCoalescedEvents = () => [e]; /* (a move made from a Pencil's touch has none, and tldraw would skip it) */ if (act.hold && Math.hypot(q[0] - act.at[0], q[1] - act.at[1]) > 2.5) { act.at = q; holdTl(); } return; }
      if (act.k === 'erase') { // a fast swipe: every coalesced position, and the path between them in half-eraser steps, so no stroke is skipped
        const r = Ink.rub.r / k; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; let hit = false;
        for (const ev of (evs && evs.length ? evs : [e])) { const q2 = ev === e ? q : P(ev); const l = act.last || q2; const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(q2[0] - l[0], q2[1] - l[1]) / (r / 2))));
          for (let j = 1; j <= n; j++) if (Ink.erase(ink, [l[0] + (q2[0] - l[0]) * j / n, l[1] + (q2[1] - l[1]) * j / n], r, act.ch, Ink.rub.m)) hit = true; act.last = q2; }
        if (hit) rubbed(ink); return; }
      if (act.k === 'stroke') { if (LINEY.has(act.snap.t)) { act.snap.x2 = q[0]; act.snap.y2 = q[1]; ctl.repaintSoon(); } return; }
      if (act.k === 'shape') {
        const s = act.s;
        if (BOXY.has(s.t)) { let w = q[0] - act.x0, h = q[1] - act.y0; if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; } s.x = Math.min(act.x0, act.x0 + w); s.y = Math.min(act.y0, act.y0 + h); s.w = Math.abs(w); s.h = Math.abs(h); }
        else { s.x2 = q[0]; s.y2 = q[1]; if (e.shiftKey) { const ang = Math.round(Math.atan2(q[1] - act.y0, q[0] - act.x0) / (Math.PI / 4)) * Math.PI / 4; const L = Math.hypot(q[0] - act.x0, q[1] - act.y0); s.x2 = act.x0 + L * Math.cos(ang); s.y2 = act.y0 + L * Math.sin(ang); } }
        ctl.repaintSoon(); return;
      }
      if (act.k === 'cells') { const cs = Ink.cellSel(ctl); if (cs) { const c = Ink.cellAt(cs.s, q[0], q[1]); if (c[0] !== cs.b[0] || c[1] !== cs.b[1]) { cs.b = c; ctl.repaintSoon(); } } return; }
      if (act.k === 'move') { const dx = q[0] - act.x0, dy = q[1] - act.y0; if (Math.abs(dx) + Math.abs(dy) > 1) act.moved = true; act.items.forEach((it, i) => moveTo(it, act.g[i], dx, dy, false)); fit(act.items); ctl.repaintSoon(); return; }
      if (act.k === 'resize') {
        const it = act.it, g = act.g;
        if (BOXY.has(it.t)) {
          if (it.t === 'text') { it.w = Math.max(60, q[0] - g.x); }
          else { const opp = [[g.x + g.w, g.y + g.h], [g.x, g.y + g.h], [g.x, g.y], [g.x + g.w, g.y]][act.i]; it.x = Math.min(opp[0], q[0]); it.y = Math.min(opp[1], q[1]); it.w = Math.max(8, Math.abs(q[0] - opp[0])); it.h = Math.max(8, Math.abs(q[1] - opp[1])); if (it.t === 'img') { it.h = it.w * g.h / g.w; if (opp[1] > g.y) it.y = opp[1] - it.h; } }
        } else if (act.i === 2) { if (it.style !== 'elbow') { if (act.b0 == null) act.b0 = it.bend || 0; it.style = 'curve'; const g2 = Ink.lineGeo(Object.assign({}, it, { bend: 0 }), Ink.shapeMap(ink)); const pj = (pt) => (pt[0] - g2.m[0]) * g2.n[0] + (pt[1] - g2.m[1]) * g2.n[1]; it.bend = act.b0 + pj(q) - pj(act.q0 || q); if (Math.abs(it.bend) < 4) { delete it.style; delete it.bend; } } }
        else { if (act.i === 0) { it.x1 = q[0]; it.y1 = q[1]; } else { it.x2 = q[0]; it.y2 = q[1]; } }
        fit([it]); ctl.repaintSoon(); return;
      }
      if (act.k === 'marquee' || act.k === 'cbox') { ctl.marquee[2] = q[0]; ctl.marquee[3] = q[1]; ctl.repaintSoon(); if (act.k === 'cbox' && mode === 'page' && typeof inkRegionLive === 'function') inkRegionLive(ctl, e); }
      if (act.k === 'lasso') { const L = ctl.lasso; if (Math.hypot(q[0] - L[L.length - 2], q[1] - L[L.length - 1]) > 2 / k) { L.push(q[0], q[1]); ctl.repaintSoon(); } }
      if (act.k === 'scale') { const { opp, cor } = act; let sx = (q[0] - opp[0]) / ((cor[0] - opp[0]) || 1), sy = (q[1] - opp[1]) / ((cor[1] - opp[1]) || 1); if (!e.shiftKey) { const s0 = Math.max(0.05, (sx + sy) / 2); sx = sy = s0; } sx = Math.max(0.05, sx); sy = Math.max(0.05, sy); act.sx = sx; act.sy = sy; act.items.forEach((it, i) => { scaleTo(it, act.g[i], opp[0], opp[1], sx, sy, false); if (it.id && act.fs[i] != null) it.fs = Math.max(8, Math.min(80, act.fs[i] * Math.sqrt(sx * sy))); else if (it.id && it.txt && sx === sy) it.fs = Math.max(8, Math.min(80, (it.t === 'tbl' ? 20 : 22) * sx)); }); ctl.repaintSoon(); }
    });
    // crossed out: the writing goes, and the scribble with it
    const scrubbed = (ink, raw) => {
      const area = Ink.scrub && Geo.scribble(raw); if (!area) return false; const x = Ink.ix(ink), sp = Ink.bboxOf({ p: raw, w: 2 }), gone = x.query(sp.x, sp.y, sp.x + sp.w, sp.y + sp.h).filter(s => s.t === 'pen' && Geo.covers(area, sPts(s))); if (!gone.length) return false;
      x.removeAll(gone); const rm = gone.map(s => [x.place(s), s]), cm = Ink.ext[id] ? null : dropCmts(B(), gone.map(s => s._ib)); ctl.repaint(); ctl.save(); recordInk('erase', id, { rm, cm }); toast('Erased', 'Undo', undoHere); penTally.rubbed++; return true; };
    // a new stroke joins the page; show() puts it on the screen
    const keep = (s, p, pen, show) => {
      const ink = I(), seen = Ink.bboxOf({ p, w: s.w * 1.6 }); delete s.p; setPts(s, p); const at = ink.strokes.length; Ink.ix(ink).push(s, seen); show(); ctl.save(); recordInk('draw', id, { add: [s], at }); if (pen) penTally.drawn++;
      if (seen.w < 4 + s.w * 1.6 && seen.h < 4 + s.w * 1.6) lastDot = { s, t: performance.now() }; if (mode === 'page' && ctl.onStroke) ctl.onStroke(Ink.bboxOf(s, ink)); };
    const liveKeep = (a) => { const ink = I(); if (a.s.t === 'pen' && scrubbed(ink, a.in.raw)) { liveClear(); return; } keep(a.s, a.s.p, a.pt === 'pen', () => { Ink.paint(box, ink, { ctl, hide: ctl.hide, part: true }); liveClear(); }); };
    // ---- tldraw: what it asks of this page, and what the hand did in it
    const tl = () => box._tl && box._tl.ok ? box._tl.api : null;
    ctl.tlTool = () => ctl.sel.size || !['pen', 'hl'].includes(Ink.tool) ? 'select' : Ink.tool === 'hl' ? 'highlight' : 'draw';
    ctl.tlOn = { pts: sPts, look: (s, map) => Ink.svgShape(s, map), linePoints: Ink.linePoints, isLine: s => LINEY.has(s.t), solid: s => !!(s.fill || s.txt || s.t === 'tbl' || s.t === 'img' || s.t === 'text'), boxOf: s => BOXY.has(s.t) ? Ink.boxOf(s) : { x: 0, y: 0, w: 1, h: 1 },
      pen: () => Ink.tool === 'hl' ? { c: Ink.hlColor, w: HL_W[Ink.hlSize] || 18 } : { c: Ink.color, w: Ink.size },
      ready(t) { const b = B(); if (!b) return; t.sync(Ink.data(b), box._k || 1, ctl.sel); const go = () => { if (box._tl !== t) return; if (act) { setTimeout(go, 100); return; } t.ok = true; ctl.repaint(); }; setTimeout(go, 60); }, // (shown once it has drawn the page, never in the middle of a stroke)
      select(items) { ctl.sel = new Set(items); if (!ctl.cs || !ctl.sel.has(ctl.cs.s)) ctl.cs = null; ctl.repaintSoon(); Ink.syncBars(); },
      change(ch) {
        const ink = I(), t = box._tl;
        for (const a of ch.added) { const s = { t: a.hl ? 'hl' : 'pen', c: a.c, w: a.w, q: 8, tl: a.pen ? 1 : 2 }; if (!a.hl && scrubbed(ink, a.p)) { t.api.drop(a.id); continue; } keep(s, a.p, a.pen, () => t.adopt(a.id, s)); }
        const moved = ch.changed.map(c => [t.item(c.id), c]).filter(m => m[0]); if (!moved.length) return; const before = begin(), map = Ink.shapeMap(ink), on = new Set(moved.map(m => m[0].id)), x = Ink.ix(ink);
        for (const [it, c] of moved) {
          if (!c.box) { setPts(it, c.p); delete it._path; x.moved(it); continue; }
          if (c.line) { if (!c.x && !c.y) continue; if (it.a1 && !on.has(it.a1)) Ink.unbind(it, 1, map); if (it.a2 && !on.has(it.a2)) Ink.unbind(it, 2, map); it.x1 += c.x; it.y1 += c.y; it.x2 += c.x; it.y2 += c.y; continue; }
          const w = Math.round(c.w * 10) / 10; if (it.t === 'text') { if (Math.abs(w - it.w) > 0.5) { it.w = w; delete it.h; delete it._h; } } else { it.w = w; it.h = Math.round(c.h * 10) / 10; } it.x = Math.round(c.x * 10) / 10; it.y = Math.round(c.y * 10) / 10; }
        fit(moved.map(m => m[0]), true); ctl.repaint(); ctl.save('move', before); layoutCmts();
      } };
    const pass = (e, q) => { const t = tl(); act = { k: 'tl', pid: e.pointerId, pt: e.pointerType, e, at: q }; if (t.editor.getCurrentToolId() !== ctl.tlTool()) t.tool(ctl.tlTool()); t.press('pointerdown', e); try { box.setPointerCapture(e.pointerId); } catch (er) {} };
    // held still at the end of a stroke: it becomes the shape it looks like
    const holdTl = () => { clearTimeout(act.hold); act.hold = setTimeout(() => { const t = tl(), a = act; if (!t || !a || a.k !== 'tl') return; const p = t.drawing(), r = p && Ink.recognize(p); if (!r) return; t.stop(); t.press('pointerup', a.e);
      act = { k: 'stroke', pid: a.pid, pt: a.pt, s: { t: 'pen', c: Ink.color, w: Ink.size }, in: { line: () => p, raw: p }, snap: Object.assign(Ink.newShape(r.t, 0, 0), r, { c: Ink.color, sw: Math.max(2, Ink.size) }) }; ctl.temp = act.snap; ctl.repaint(); }, 800); };
    const nearSel = (q, k) => { let g = null; for (const it of ctl.sel) { const b = Ink.bboxOf(it, I()); g = g ? [Math.min(g[0], b.x), Math.min(g[1], b.y), Math.max(g[2], b.x + b.w), Math.max(g[3], b.y + b.h)] : [b.x, b.y, b.x + b.w, b.y + b.h]; } const d = 14 / k; return !!g && q[0] > g[0] - d && q[1] > g[1] - d && q[0] < g[2] + d && q[1] < g[3] + d; };
    ctl.repaintSoon(); // (now tldraw can take the page)
    const end = (e) => {
      if (e && act && act.pid != null && e.pointerId !== act.pid) return;
      if (e && e.type === 'pointerup' && act && act.k === 'stroke' && !act.snap && act.pt === 'pen') strokeMove(e); // (up to where the pen left the page: a quick stroke has few points)
      const a = act; act = null; state.inkActive = false; if (!a) return; if (a.k === 'tl') { clearTimeout(a.hold); const t = tl(); if (t) t.press('pointerup', e || a.e); return; } if (a.k === 'stroke') a.s.p = a.in.line();
      if (a.k === 'erase' && Ink.tool !== 'erase') { box._curKey = ''; INK_CUR.apply(box); }
      if (a.k === 'pan') return;
      clearTimeout(a.hold);
      const ink = I();
      if (a.k === 'erase') {
        // the pieces left go last, so undo and redo find them; a stroke gone comes back at its old place
        const x = Ink.ix(ink), add = [...a.ch.add]; for (const s of add) { x.remove(s); x.push(s); }
        const rm = a.ch.rm.sort((p, q) => p._o - q._o).map(s => [x.place(s), s]), sh = a.sh ? shapesText(ink) : '', op = {}; if (rm.length) op.rm = rm; if (add.length) { op.add = add; op.at = 1e9; } if (sh !== a.sh) op.sh = [a.sh, sh];
        if (!Ink.ext[id] && add.length) { const cut = new Set(a.ch.rm.map(inkKey)); for (const c of B().comments || []) if (c.of && c.of.some(k => cut.has(k))) c.of = c.of.concat(add.filter(s => inArea(c.region, s._ib)).map(inkKey)); } // (what is left of a stroke still belongs to its comment)
        if (!Ink.ext[id]) op.cm = dropCmts(B(), a.ch.rm.map(s => s._ib).concat(op.sh ? goneShapes(JSON.parse(op.sh[0]), ink.shapes) : []));
        if (rm.length || op.sh) { ctl.save(); recordInk('erase', id, op); }
        if (Ink.rub.back && a.ch.rm.length && Ink.tool === 'erase') Ink.setTool(Ink.lastInk || 'pen');
        if (a.sh) ctl.repaint(); else ctl.repaintPart(); return; }
      if (a.k === 'stroke') {
        if (a.snap) { liveClear(); const s = a.snap; if (LINEY.has(s.t)) { const hb1 = Ink.boxAt(ink, s.x1, s.y1, null, 12), hb2 = Ink.boxAt(ink, s.x2, s.y2, null, 12); if (hb1 && hb2 && hb1 !== hb2) { s.t = 'arrow'; Ink.bindEnd(s, 1, hb1, s.x1, s.y1); Ink.bindEnd(s, 2, hb2, s.x2, s.y2); } } const bf = a.before || begin(); add(s); ctl.temp = null; ctl.repaint(); ctl.save('draw shape', bf); toast('Snapped: ' + ({ rect: 'box', ellipse: 'ellipse', line: 'straight line', arrow: 'arrow', triangle: 'triangle', rtriangle: 'right triangle', diamond: 'diamond' }[s.t] || 'shape'), 'Undo', undoHere); return; }
        liveKeep(a);
        return;
      }
      if (a.k === 'shape') {
        const s = a.s; ctl.temp = null;
        if (BOXY.has(s.t) && s.w < 8 && s.h < 8) { const dw = s.t === 'tbl' ? [420, 150] : (SHP[s.t] && SHP[s.t][3]) || [160, 80]; s.x = a.x0 - dw[0] / 2; s.y = a.y0 - dw[1] / 2; s.w = dw[0]; s.h = dw[1]; if (s.t === 'tbl') { const W = I().w || 1000, H = I().h || 1e9; s.w = Math.min(s.w, W - 20); s.x = Math.max(10, Math.min(a.x0, W - s.w - 10)); s.y = Math.max(10, Math.min(a.y0, H - s.h - 10)); } }
        if (LINEY.has(s.t) && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 8) { s.x2 = s.x1 + 160; s.y2 = s.y1; }
        if (LINEY.has(s.t)) { const hb = Ink.boxAt(ink, s.x2, s.y2, null, 12); if (hb && hb.id !== s.a1) Ink.bindEnd(s, 2, hb, s.x2, s.y2); if (s.style === 'curve' && !s.bend) s.bend = -0.22 * Math.hypot(s.x2 - s.x1, s.y2 - s.y1); }
        // with a stylus you go straight back to writing (the new shape stays selected: drag it to move, write elsewhere to deselect); a mouse switches to Select
        add(s); ctl.sel = new Set([s]); if (a.pt === 'pen') { ctl._tmpSel = true; Ink.setTool(Ink.lastInk || 'pen'); } else Ink.setTool('select'); ctl.repaint(); ctl.save('add shape', a.before); Ink.syncBars(); return;
      }
      if (a.k === 'cells') { Ink.syncBars(); return; }
      if (a.k === 'move') { ctl.hide = null; if (!a.moved && a.cell) ctl.cs = { s: a.items[0], a: a.cell, b: a.cell }; const q = e ? P(e) : [a.x0, a.y0]; if (a.moved) { a.items.forEach((it, i) => moveTo(it, a.g[i], q[0] - a.x0, q[1] - a.y0, true)); fit(a.items, true); } ctl.repaint(); if (a.moved) { ctl.save('move', a.before); layoutCmts(); } return; }
      if (a.k === 'scale') { ctl.hide = null; if (a.sx) { a.items.forEach((it, i) => scaleTo(it, a.g[i], a.opp[0], a.opp[1], a.sx, a.sy, true)); fit(a.items, true); } ctl.repaint(); if (a.sx) { ctl.save('resize', a.before); layoutCmts(); } return; }
      if (a.k === 'lasso') { ctl._tmpSel = !!a.barrel || (ctl._tmpSel && !['select', 'lasso'].includes(Ink.tool));
        const L = ctl.lasso || []; ctl.lasso = null;
        let lb = null; if (L.length >= 8) { lb = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < L.length; i += 2) lb = [Math.min(lb[0], L[i]), Math.min(lb[1], L[i + 1]), Math.max(lb[2], L[i]), Math.max(lb[3], L[i + 1])]; }
        if (lb) for (const it of [...ink.shapes, ...Ink.ix(ink).query(...lb)]) {
          if (it.id) { const b = Ink.bboxOf(it, ink); if (inPoly(b.x + b.w / 2, b.y + b.h / 2, L)) ctl.sel.add(it); continue; }
          const p = sPts(it); const n = p.length / 3; const step = Math.max(1, Math.floor(n / 40)); let tot = 0, hit = 0; for (let i = 0; i < n; i += step) { tot++; if (inPoly(p[i * 3], p[i * 3 + 1], L)) hit++; } if (tot && hit / tot >= 0.6) ctl.sel.add(it);
        }
        ctl.repaint(); Ink.syncBars(); return;
      }
      if (a.k === 'resize') { const it = a.it; if (LINEY.has(it.t)) { const end1 = Ink.boxAt(ink, it.x1, it.y1, it, 12), end2 = Ink.boxAt(ink, it.x2, it.y2, it, 12); if (a.i === 0 && end1 && end1.id !== it.a2) Ink.bindEnd(it, 1, end1, it.x1, it.y1); if (a.i === 1 && end2 && end2.id !== it.a1) Ink.bindEnd(it, 2, end2, it.x2, it.y2); } fit([it], true); ctl.repaint(); ctl.save('resize', a.before); layoutCmts(); return; }
      if (a.k === 'cbox') {
        const m = ctl.marquee; ctl.marquee = null; ctl.repaint(); if (typeof inkRegionLive === 'function') inkRegionLive(null);
        // on handwritten pages the box may run on over the next page(s): it is split per page, the first page holds the comment
        const parts = mode === 'page' && typeof inkRegionParts === 'function' ? inkRegionParts(ctl, m, e) : null;
        if (parts && parts.length) { const r0 = parts[0].region; if (r0.w >= 8 && (parts.length > 1 || r0.h >= 8) && typeof onInkRegion === 'function') onInkRegion(parts[0].b, r0, parts.slice(1)); return; }
        const r = { x: Math.round(Math.min(m[0], m[2])), y: Math.round(Math.min(m[1], m[3])), w: Math.round(Math.abs(m[2] - m[0])), h: Math.round(Math.abs(m[3] - m[1])) };
        if (r.w >= 8 && r.h >= 8 && typeof onInkRegion === 'function') onInkRegion(ctl.id, r);
        return;
      }
      if (a.k === 'marquee') {
        const m = ctl.marquee; ctl.marquee = null; const x0 = Math.min(m[0], m[2]), x1 = Math.max(m[0], m[2]), y0 = Math.min(m[1], m[3]), y1 = Math.max(m[1], m[3]);
        if (x1 - x0 > 3 || y1 - y0 > 3) for (const it of [...ink.shapes, ...Ink.ix(ink).query(x0, y0, x1, y1)]) { const b = Ink.bboxOf(it, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; const inside = it.id ? (b.x >= x0 && b.x + b.w <= x1 && b.y >= y0 && b.y + b.h <= y1) : (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1); if (inside) ctl.sel.add(it); }
        ctl.repaint(); Ink.syncBars();
      }
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('lostpointercapture', e => { if (act && act.k !== 'pan' && (act.pid == null || e.pointerId === act.pid)) end(null); });
    const picsIn = d => d ? [...d.files || []].filter(f => /^image\//.test(f.type)) : [];
    box.addEventListener('paste', e => { if (e.target !== box || Ink.cellSel(ctl)) return; const l = picsIn(e.clipboardData); if (!l.length && !Ink.clip) return; e.preventDefault(); e.stopPropagation(); if (l.length) Ink.addPics(ctl, l); else Ink.paste(ctl); });
    box.addEventListener('drop', e => { const l = picsIn(e.dataTransfer); if (!l.length) return; e.preventDefault(); e.stopPropagation(); Ink.addPics(ctl, l, P(e)); });
    box.addEventListener('paste', e => { const cs = Ink.cellSel(ctl); if (!cs || e.target !== box) return; const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || Ink.cellClip || ''; if (!t) return;
      e.preventDefault(); e.stopPropagation(); const rows = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(r => r.split('\t')); const T = cs.s; const before = begin(); const one = rows.length === 1 && rows[0].length === 1;
      if (one) { for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = rows[0][0].trim(); } // one value into every selected cell
      else { while (T.rows < cs.r0 + rows.length) { T.cells.push(Array(T.cols).fill('')); T.h += T.h / T.rows; T.rows++; } const nc = Math.max(...rows.map(r => r.length)); while (T.cols < cs.c0 + nc) { T.cells.forEach(r => r.push('')); T.w += T.w / T.cols; T.cols++; }
        rows.forEach((r, i) => r.forEach((v, j) => { T.cells[cs.r0 + i][cs.c0 + j] = v.trim(); })); cs.a = [cs.r0, cs.c0]; cs.b = [cs.r0 + rows.length - 1, cs.c0 + nc - 1]; }
      ctl.repaint(); ctl.save('paste cells', before); });
    box.addEventListener('contextmenu', e => { if (e.target.closest('.dlabel-wrap')) return; e.preventDefault(); e.stopPropagation(); });
    box.addEventListener('keydown', e => {
      if (e.target !== box) return;
      const mod = e.metaKey || e.ctrlKey; const k = e.key.toLowerCase(); const ink = I();
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      const cs = Ink.cellSel(ctl);
      if (cs) { const T = cs.s;
        if (e.key === 'Delete' || e.key === 'Backspace') { stop(); const before = begin(); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = ''; ctl.repaint(); ctl.save('clear cells', before); return; }
        if (e.key === 'Escape') { stop(); ctl.cs = null; ctl.repaint(); Ink.syncBars(); return; }
        if (e.key === 'Enter' || e.key === 'F2') { stop(); T._cell = cs.a.slice(); editLabel(T); return; }
        if (e.key.startsWith('Arrow') && !mod) { stop(); const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; const from = e.shiftKey ? cs.b : cs.a; const c = [from[0] + d[0], from[1] + d[1]];
          if (e.shiftKey) cs.b = c; else { cs.a = c; cs.b = c.slice(); } Ink.cellSel(ctl); ctl.repaint(); return; }
        if (e.key === 'Tab') { stop(); let [i, j] = cs.a; j += e.shiftKey ? -1 : 1; if (j >= T.cols) { j = 0; i = Math.min(T.rows - 1, i + 1); } if (j < 0) { j = T.cols - 1; i = Math.max(0, i - 1); } cs.a = [i, j]; cs.b = [i, j]; ctl.repaint(); return; }
        if (mod && (k === 'c' || k === 'x')) { stop(); const t = Ink.cellsTsv(cs); try { navigator.clipboard.writeText(t); } catch (x) {} Ink.cellClip = t; if (k === 'x') { const before = begin(); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = ''; ctl.repaint(); ctl.save('cut cells', before); } toast(k === 'x' ? 'Cut' : 'Copied'); return; }
        if (mod && k === 'v') return; // the paste event fills the cells
        if (!mod && !e.altKey && e.key.length === 1) { stop(); const before = begin(); T._cell = cs.a.slice(); T.cells[cs.a[0]][cs.a[1]] = ''; editLabel(T, before, e.key); return; } // typing replaces the cell, like a spreadsheet
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && ctl.sel.size) { stop(); Ink.delSel(ctl); return; }
      if (e.key === 'Escape') { stop(); if (ctl.sel.size) { ctl.sel.clear(); ctl.repaint(); Ink.syncBars(); } else if (mode === 'block') stopEdit(true); else if (mode === 'page' && typeof PZ !== 'undefined' && PZ.full) PZ.setFull(false); return; }
      if (mod && k === 'a') { stop(); ctl.sel = new Set([...ink.shapes, ...ink.strokes]); ctl.repaint(); Ink.syncBars(); return; }
      if (mod && k === 'd' && ctl.sel.size) { stop(); Ink.dupSel(ctl); return; }
      if (mod && (k === 'c' || k === 'x') && ctl.sel.size) { stop(); Ink.copySel(ctl, k === 'x'); return; }
      if (mod && k === 'v') { if (Ink.clip && !Ink.clip.old) { stop(); Ink.paste(ctl); } return; } // (else the paste event below: there may be a picture)
      const scr = typeof Scratch !== 'undefined' && Scratch.b && Scratch.b.id === id; // the scratch paper has its own undo history
      if (mod && k === 'z') { stop(); if (scr) Scratch.undo(e.shiftKey ? 1 : -1); else if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === 'y') { stop(); if (scr) Scratch.undo(1); else redo(); return; }
      if (e.key === 'Enter' && ctl.sel.size === 1) { const it = [...ctl.sel][0]; if (it.id) { stop(); editLabel(it); } return; }
      if (e.key.startsWith('Arrow') && ctl.sel.size) { stop(); const d = e.shiftKey ? 10 : 2; const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0; const before = begin(); for (const it of ctl.sel) moveTo(it, geom(it), dx, dy, true); fit([...ctl.sel], true); ctl.repaint(); ctl.save('nudge', before); layoutCmts(); return; }
      if (ctl.label && !mod && e.key.length === 1) { stop(); ctl.label.ed.focus(); RT.insert(ctl.label.ed, e.key); return; }
      if (!mod && !e.altKey && e.key.length === 1 && ctl.sel.size === 1) { const it = [...ctl.sel][0]; if (it.id && it.t !== 'img' && !(shpGeo(it) || {}).notext) { stop(); editLabel(it, null, e.key); return; } }
      if (!mod && !e.altKey && INK_KEYS[k]) { stop(); Ink.setTool(INK_KEYS[k]); return; }
    });
    return ctl;
  },
  delSel(ctl) {
    const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b); const before = snap([ctl.id]); const map = Ink.shapeMap(ink), places = [...ctl.sel].map(s => Ink.bboxOf(s, ink));
    ink.strokes = ink.strokes.filter(s => !ctl.sel.has(s)); const gone = new Set([...ctl.sel].filter(x => x.id).map(x => x.id));
    ink.shapes = ink.shapes.filter(s => !ctl.sel.has(s)); for (const s of ink.shapes) { if (gone.has(s.a1)) Ink.unbind(s, 1, map); if (gone.has(s.a2)) Ink.unbind(s, 2, map); }
    if (!Ink.ext[ctl.id]) dropCmts(b, places); ctl.sel.clear(); ctl.repaint(); ctl.save('delete', before); Ink.syncBars();
  },
  dupSel(ctl) {
    const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b); const before = snap([ctl.id]); const idmap = {}; const out = [];
    for (const it of ctl.sel) { const c = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); if (c.id) { idmap[c.id] = c.id = uid('s'); } out.push(c); }
    for (const c of out) { if (c.id) { if (BOXY.has(c.t)) { c.x += 24; c.y += 24; } else { if (c.a1) c.a1 = idmap[c.a1]; else { c.x1 += 24; c.y1 += 24; } if (c.a2) c.a2 = idmap[c.a2]; else { c.x2 += 24; c.y2 += 24; } if (!c.a1) { delete c.a1; delete c.f1; } if (!c.a2) { delete c.a2; delete c.f2; } } ink.shapes.push(c); } else { setPts(c, sPts(c).map((v, i) => i % 3 === 2 ? v : v + 24)); ink.strokes.push(c); } }
    ctl.sel = new Set(out); ctl.repaint(); ctl.save('duplicate', before);
  },
  // toolbar clicks (block toolbar or the handwritten-notes toolbar)
  onBar(e, bar, ctlFor) {
    const hc = e.target.closest('[data-hc]');
    if (hc) { Ink.hlColor = hc.dataset.hc; lsSet('nb.hlColor', Ink.hlColor); const ctl0 = ctlFor(); if (ctl0 && ctl0.sel.size) { const before = snap([ctl0.id]); for (const it of ctl0.sel) if (!it.id) { it.t = 'hl'; it.c = Ink.hlColor; it.w = Math.max(it.w || 0, 10); delete it._bb; } ctl0.repaint(); ctl0.save('colour', before); } else Ink.setTool('hl'); Ink.syncBars(); return; }
    const t = e.target.closest('[data-it]'), c = e.target.closest('[data-ic]'), s = e.target.closest('[data-is]'), a = e.target.closest('[data-ia]');
    if (t) document.querySelectorAll('.pop.shpgrid, .menu').forEach(p => p.remove()); // choosing a tool closes the shapes / lines dropdown
    const ctl = ctlFor(); const withSel = ctl && ctl.sel.size ? ctl : null;
    const pn = e.target.closest('[data-pen]');
    if (pn && !withSel) { const i = +pn.dataset.pen; if (Ink.tool === 'pen' && Ink.pen === i) Ink.lookPop(pn, bar, ctlFor); else { closePops(); Ink.usePen(i); } return; }
    if (t && t.dataset.it === Ink.tool && !withSel && ['pen', 'hl', 'erase'].includes(Ink.tool)) { if (Ink.tool === 'erase') Ink.rubPop(t); else Ink.lookPop(t, bar, ctlFor); return; } // the tool in use, tapped again: change it
    if (t) { Ink.setTool(t.dataset.it); if (ctl && !['select', 'lasso'].includes(t.dataset.it) && ctl.sel.size) { ctl.sel.clear(); ctl.repaint(); } }
    if (c || pn) { const col = pn ? Ink.pens[+pn.dataset.pen].c : c.dataset.ic; if (withSel) { const before = snap([ctl.id]); for (const it of ctl.sel) { it.c = col; if (it.t === 'hl') { it.t = 'pen'; it.w = Ink.size; delete it._bb; } } ctl.repaint(); ctl.save('color', before); } else { Ink.color = col; Ink.keepPen(); } if (withSel) {} else if (Ink.tool === 'erase' || Ink.tool === 'select') Ink.setTool('pen'); }
    if (s) { const w = +s.dataset.is; if (!withSel) { if (Ink.tool === 'hl') { Ink.hlSize = w; lsSet('nb.hlSize', w); } else { Ink.size = w; Ink.keepPen(); } } if (withSel) { const before = snap([ctl.id]); for (const it of ctl.sel) { if (it.id) it.sw = Ink.sw(w); else { it.w = it.t === 'hl' ? HL_W[w] || 18 : w; delete it._bb; } } ctl.repaint(); ctl.save('thickness', before); } }
    if (a) {
      const k = a.dataset.ia;
      if (k === 'fill') { if (withSel) { const before = snap([ctl.id]); const on = ![...ctl.sel].some(x => x.fill); for (const it of ctl.sel) if (it.id && BOXY.has(it.t) && it.t !== 'text') { if (on) it.fill = 1; else delete it.fill; } ctl.repaint(); ctl.save('fill', before); } else { Ink.fill = !Ink.fill; lsSet('nb.inkFill', Ink.fill ? '1' : '0'); } }
      if (k === 'penonly') { Ink.penOnly = a.checked; lsSet('nb.penOnly', a.checked ? '1' : '0'); Ink.syncBars(); return; }
      if (k === 'finger') { Ink.penOnly = !Ink.penOnly; lsSet('nb.penOnly', Ink.penOnly ? '1' : '0'); Ink.syncBars(); toast(Ink.penOnly ? 'A finger scrolls — draw with the stylus' : 'Your finger draws now'); return; }
      if (k === 'snap') { Ink.snapPages = a.checked; lsSet('nb.inkSnap', a.checked ? '1' : '0'); return; }
      if (k === 'shapes') { Ink.shapePicker(a); return; }
      if (k === 'pic') { const tc = Ink.active && document.body.contains(Ink.active.box) ? Ink.active : ctl; if (tc) Ink.pickPic(tc); return; }
      if (k === 'look') { if (Ink.tool === 'erase' && !withSel) Ink.rubPop(a); else Ink.lookPop(a, bar, ctlFor); return; }
      if (k === 'scrub') { Ink.scrub = !Ink.scrub; lsSet('nb.scrub', Ink.scrub ? '1' : '0'); Ink.syncBars(); return; }
      if (k === 'setup' && ctl) { openMenu(a, Ink.setupItems(Ink.data(inkB(ctl.id)), v => { change('background', [ctl.id], () => { Ink.data(inkB(ctl.id)).bg = v; }); lsSet('nb.inkbg', v); ctl.repaint(); ctl.save(); })); return; }
      if (withSel && (k === 'fsm' || k === 'fsp')) { const before = snap([ctl.id]); for (const it of ctl.sel) if (it.id) it.fs = Math.max(10, Math.min(60, (it.fs || 22) + (k === 'fsp' ? 3 : -3))); ctl.repaint(); ctl.save('text size', before); }
      if (withSel && k === 'style') { const before = snap([ctl.id]); for (const it of ctl.sel) if (it.id && LINEY.has(it.t)) { if (!it.style) { it.style = 'curve'; const L = Math.hypot((it.x2 || 0) - (it.x1 || 0), (it.y2 || 0) - (it.y1 || 0)); it.bend = it.bend || -Math.max(30, 0.22 * L); } else if (it.style === 'curve') it.style = 'elbow'; else { delete it.style; delete it.bend; } } ctl.repaint(); ctl.save('line style', before); }
      if (withSel && k === 'asksel') { // what you circled, as a comment on that part of the page: it can be asked about like any other
        const ink = Ink.data(inkB(ctl.id)); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const it of ctl.sel) { const b = Ink.bboxOf(it, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
        x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(ink.w || 1000, x1 + 8); y1 = Math.min(ink.h || 420, y1 + 8); const items = [...ctl.sel]; ctl.sel.clear(); ctl.repaint(); Ink.syncBars();
        onInkRegion(ctl.id, { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) }, null, items); return; }
      if (withSel && k === 'del') Ink.delSel(ctl);
      if (withSel && (k === 'copy' || k === 'cut') && Ink.cellSel(ctl)) { const cs = Ink.cellSel(ctl); const t = Ink.cellsTsv(cs); try { navigator.clipboard.writeText(t); } catch (x) {} Ink.cellClip = t; if (k === 'cut') { const before = snap([ctl.id]); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) cs.s.cells[i][j] = ''; ctl.repaint(); ctl.save('cut cells', before); } toast(k === 'cut' ? 'Cut' : 'Copied'); ctl.box.focus({ preventScroll: true }); }
      else if (withSel && (k === 'copy' || k === 'cut')) Ink.copySel(ctl, k === 'cut');
      if (withSel && k === 'dup') Ink.dupSel(ctl);
      if (k === 'paste') { const tc = Ink.active && document.body.contains(Ink.active.box) ? Ink.active : ctl; if (tc) Ink.paste(tc); return; }
      if (withSel && /^t(row|col)[+-]$|^thead$/.test(k)) {
        const it = [...ctl.sel][0]; if (it && it.t === 'tbl') { const before = snap([ctl.id]); Ink.tblFix(it);
          const cs = Ink.cellSel(ctl);
          if (cs && k === 'trow+') { it.cells.splice(cs.r1 + 1, 0, Array(it.cols).fill('')); it.h += it.h / it.rows; it.rows++; }
          else if (cs && k === 'tcol+') { it.cells.forEach(r => r.splice(cs.c1 + 1, 0, '')); const W = (Ink.data(inkB(ctl.id)) || {}).w || 1e9; if (it.x + it.w * (it.cols + 1) / it.cols <= W - 10) it.w += it.w / it.cols; it.cols++; }
          else if (cs && k === 'trow-' && cs.r1 - cs.r0 + 1 < it.rows) { const n = cs.r1 - cs.r0 + 1; it.h -= it.h * n / it.rows; it.rows -= n; it.cells.splice(cs.r0, n); ctl.cs = null; }
          else if (cs && k === 'tcol-' && cs.c1 - cs.c0 + 1 < it.cols) { const n = cs.c1 - cs.c0 + 1; it.w -= it.w * n / it.cols; it.cols -= n; it.cells.forEach(r => r.splice(cs.c0, n)); ctl.cs = null; }
          else if (cs && (k === 'trow-' || k === 'tcol-')) {}
          else if (k === 'trow+') { it.cells.push(Array(it.cols).fill('')); it.h += it.h / it.rows; it.rows++; }
          else if (k === 'tcol+') { it.cells.forEach(r => r.push('')); const W = (Ink.data(inkB(ctl.id)) || {}).w || 1e9; if (it.x + it.w * (it.cols + 1) / it.cols <= W - 10) it.w += it.w / it.cols; it.cols++; }
          else if (k === 'trow-' && it.rows > 1) { it.h -= it.h / it.rows; it.rows--; it.cells.pop(); }
          else if (k === 'tcol-' && it.cols > 1) { it.w -= it.w / it.cols; it.cols--; it.cells.forEach(r => r.pop()); }
          if (k === 'thead') { if (it.head) delete it.head; else it.head = 1; }
          ctl.repaint(); ctl.save('table', before); } }
      if (withSel && (k === 'head' || k === 'dash' || k === 'front')) {
        const before = snap([ctl.id]); const ink = Ink.data(inkB(ctl.id));
        for (const it of ctl.sel) { if (!it.id) continue; if (k === 'head' && LINEY.has(it.t)) { if (it.t === 'line') it.t = 'arrow'; else if (!it.both) it.both = 1; else { it.t = 'line'; delete it.both; } } if (k === 'dash' && LINEY.has(it.t)) { if (it.dash) delete it.dash; else it.dash = 1; } }
        if (k === 'front') { const sel = ink.shapes.filter(x => ctl.sel.has(x)); ink.shapes = ink.shapes.filter(x => !ctl.sel.has(x)).concat(sel); const st = ink.strokes.filter(x => ctl.sel.has(x)); ink.strokes = ink.strokes.filter(x => !ctl.sel.has(x)).concat(st); }
        ctl.repaint(); ctl.save('style', before);
      }
      if (ctl && k === 'taller') { change('more space', [ctl.id], () => { const ink = Ink.data(inkB(ctl.id)); ink.h = (ink.h || 420) + 260; }); ctl.repaint(); ctl.save(); }
      if (ctl && k === 'done') { stopEdit(); return; }
      if (ctl && k === 'ai') { openMenu(a, [...NBH.INK_MODES.map(([v, l, h]) => ({ html: '✦ ' + l + (inkMode() === v ? ' ✓' : '') + '<small>' + h + ' · typed notes go below, drawing stays</small>', fn: () => { setInkMode(v); photoAI(ctl.id, 'transcribe'); } })), { html: 'Tidy into a clean diagram<small>adds a neat version below</small>', fn: () => photoAI(ctl.id, 'diagram') }, { html: 'Explain this sketch', fn: () => photoAI(ctl.id, 'explain') }]); return; }
    }
    Ink.syncBars();
  }
};
// ---- OneNote-style pen tip instead of a crosshair: a dot in the pen colour as wide as the line it will draw
// (highlighter: a see-through nib in its colour; eraser: a ring the size of what it rubs out). Stylus never gets a crosshair.
const INK_CUR = {
  svg(w, h, body) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + body + '</svg>') + '") ' + Math.floor(w / 2) + ' ' + Math.floor(h / 2); },
  scale(box) { const b = inkB(box.dataset.ink); const ink = b && b.ink; const w = box.clientWidth; return ink && w ? w / VW(ink) : 1; },
  css(tool, k, pen) {
    const f = n => Math.round(n * 10) / 10;
    if (tool === 'pen') { const d = Math.max(2.5, Math.min(28, Ink.size * k * 1.15 + 0.8)); const S = Math.ceil(d + 4) | 1; const m = /^#([0-9a-f]{6})$/i.exec(Ink.color || ''), n = m ? parseInt(m[1], 16) : 0; const light = m && (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.45; // a light pen colour gets a dark rim so the tip shows on white paper
      return INK_CUR.svg(S, S, '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + f(d / 2) + '" fill="' + Ink.color + '" stroke="' + (light ? '#1B2430' : '#fff') + '" stroke-opacity="' + (light ? '.6' : '.75') + '" stroke-width=".8"/>') + ', auto'; }
    if (tool === 'hl') { const L = Math.max(8, Math.min(48, (HL_W[Ink.hlSize] || 18) * k)); const W = Math.max(4, Math.round(L * 0.38)); const S = Math.ceil(L + 4) | 1; return INK_CUR.svg(S, S, '<rect x="' + f((S - W) / 2) + '" y="' + f((S - L) / 2) + '" width="' + W + '" height="' + f(L) + '" rx="1.5" fill="' + Ink.hlColor + '" fill-opacity=".6" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>') + ', auto'; }
    if (tool === 'erase') { const r = Ink.rub.r, S = 2 * r + 3, c = '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + r + '"'; return INK_CUR.svg(S, S, c + ' fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="2.4"/>' + c + ' fill="none" stroke="#3b4350" stroke-width="1.2"/>') + ', auto'; }
    if (tool === 'select' || tool === 'text') return '';
    // shapes, lines, tables, area comments, lasso: the mouse keeps its crosshair; a stylus gets a small ring
    if (pen) return INK_CUR.svg(11, 11, '<circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="' + (tool === 'cbox' ? '#7A3E9D' : Ink.color) + '" stroke-width="1.2"/>') + ', auto';
    return '';
  },
  apply(box, pen) {
    if (!box || !box.classList.contains('edit')) return; if (pen != null) box._curPen = pen;
    const k = INK_CUR.scale(box); const key = Ink.tool + '|' + Ink.color + '|' + Ink.hlColor + '|' + Ink.size + '|' + Ink.hlSize + '|' + Ink.rub.r + '|' + Math.round(k * 50) + '|' + (box._curPen ? 1 : 0);
    if (box._curKey === key) return; box._curKey = key; box.style.cursor = INK_CUR.css(Ink.tool, k, !!box._curPen);
  },
  refresh() { document.querySelectorAll('.drawbox.edit').forEach(b => { b._curKey = ''; INK_CUR.apply(b); }); }
};
{ const sb = Ink.syncBars; Ink.syncBars = function () { sb.apply(this, arguments); try { INK_CUR.refresh(); } catch (e) {} }; }
// palm rejection: know when the pen is down, hovering or just lifted (Ink.palm)
document.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') { Ink.penDown = true; Ink.penUpAt = performance.now(); Ink.notePen(); } }, true);
{ const up = e => { if (e.pointerType === 'pen') { Ink.penDown = false; Ink.penUpAt = performance.now(); } }; document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true); }
document.addEventListener('pointermove', e => { if (e.pointerType === 'pen') Ink.penUpAt = performance.now(); }, { capture: true, passive: true });
const inkCurOn = e => { if (e.buttons) return; const box = e.target.closest && e.target.closest('.drawbox.edit'); if (box) INK_CUR.apply(box, e.pointerType === 'pen'); };
document.addEventListener('pointerover', inkCurOn, true); document.addEventListener('pointermove', inkCurOn, { capture: true, passive: true });
// drag the bottom edge of a drawing to give it more (or less) room — never cutting off what's drawn
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('.dgrow'); if (!h) return;
  e.preventDefault(); e.stopPropagation();
  const blk = h.closest('.blk'); const id = blk && blk.dataset.id; const b = id && state.blocks.get(id); if (!b || !b.ink) return;
  const box = blk.querySelector('.drawbox'); if (!box) return; const ink = Ink.data(b); const k = box.clientWidth / (ink.w || 1000);
  let minH = 60; for (const st of ink.strokes || []) { const bb = Ink.bboxOf(st, ink); minH = Math.max(minH, bb.y + bb.h + 8); } for (const sh of ink.shapes || []) minH = Math.max(minH, (sh.y || 0) + (sh.h || 0) + 8, (sh.y1 || 0) + 8, (sh.y2 || 0) + 8);
  const y0 = e.clientY, h0 = ink.h || 420; let nh = h0; try { h.setPointerCapture(e.pointerId); } catch (er) {} blk.classList.add('dresizing');
  const mv = (ev) => { nh = Math.max(Math.ceil(minH), Math.round(h0 + (ev.clientY - y0) / k)); box.style.height = (nh * k) + 'px'; };
  const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); blk.classList.remove('dresizing');
    if (nh !== h0) { change('resize drawing', [id], () => { ink.h = nh; if (ink.ih && ink.ih > nh) ink.ih = nh; }); Store.saveBlock(state.docId, b, 0); }
    const c = Ink.ctl[id]; if (c && c.box && c.box.isConnected) c.repaint(); else { const sl = blk.querySelector('.slot'); if (sl) sl.dataset.sig = ''; renderBlock(b); } };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
}, true);
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.dgrow')) { e.stopPropagation(); e.preventDefault(); } }, true);
let inkSc = 0; document.addEventListener('scroll', () => { if (!inkSc) inkSc = requestAnimationFrame(() => { inkSc = 0; Ink.onScroll(); }); }, { capture: true, passive: true });
// drawings are drawn for the width they have: again when it changes (the window, or a panel opening beside the notes)
let inkRz, inkW = 0; const inkFit = () => { clearTimeout(inkRz); inkRz = setTimeout(() => document.querySelectorAll('.drawbox[data-ink]').forEach(box => { const id = box.dataset.ink; const b = inkB(id); if (!b) return; const c = Ink.ctl[id]; if (c && c.box === box) c.repaint(); else Ink.paint(box, b.ink || {}); }), 150); }; window.addEventListener('resize', inkFit);
window.addEventListener('blur', () => { if (Ink.clip) Ink.clip.old = true; }); // (something newer may be copied in another window: the paste event is asked first)
if (window.ResizeObserver) new ResizeObserver(() => { const w = $('blocks').clientWidth; if (w && w !== inkW) { inkW = w; inkFit(); } }).observe($('blocks'));
function cropInk(ink, bb) {
  const W = ink.w || 1000, H = ink.h || 420; const x0 = bb[0] * W, y0 = bb[1] * H, x1 = bb[2] * W, y1 = bb[3] * H; const pad = 12;
  const out = { w: Math.max(200, x1 - x0 + 2 * pad), h: Math.max(80, y1 - y0 + 2 * pad), bg: 'plain', strokes: [], shapes: [] };
  const dx = pad - x0, dy = pad - y0;
  for (const s of ink.strokes || []) { const b = Ink.bboxOf(s, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; const c = { t: s.t, c: s.c, w: s.w }; setPts(c, sPts(s).map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)); out.strokes.push(c); }
  const map = Ink.shapeMap(ink);
  for (const s of ink.shapes || []) { const b = Ink.bboxOf(s, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; const c = JSON.parse(JSON.stringify(s, (k, v) => k.startsWith('_') ? undefined : v)); if (BOXY.has(c.t)) { c.x += dx; c.y += dy; } else { const [a, e] = Ink.ends(s, map); c.x1 = a[0] + dx; c.y1 = a[1] + dy; c.x2 = e[0] + dx; c.y2 = e[1] + dy; } out.shapes.push(c); }
  const ids = new Set(out.shapes.map(s => s.id)); for (const s of out.shapes) { if (s.a1 && !ids.has(s.a1)) delete s.a1; if (s.a2 && !ids.has(s.a2)) delete s.a2; }
  return out;
}

// ---------------------------------------------------------------- handwritten notes (stylus pages)
function isInkDoc(id) { const m = state.docs.get(id || state.docId); return !!(m && m.kind === 'ink'); }
function newPageBlock() { const m = state.docs.get(state.docId) || {}; return newBlock('page', { ink: { w: 850, h: 1100, bg: m.bg || 'lines', strokes: [], shapes: [] } }); }
function addPage(afterId, quiet) {
  const b = newPageBlock(); b.pos = posAfter(afterId || state.order[state.order.length - 1]); state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); record('add page', { [b.id]: null }, [b.id]); renderAll();
  if (!quiet) PZ.go(b.id);
  return b;
}
const TRASH_ICO = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5"/></svg>';
// remove pages (undo brings them back); a handwritten note always keeps at least one page
function deletePages(ids) {
  const pages = ordered().filter(x => x.type === 'page'); ids = ids.filter(id => pages.some(p => p.id === id)); if (!ids.length) return;
  if (state.editing && ids.includes(state.editing)) stopEdit();
  const nums = ids.map(id => pages.findIndex(p => p.id === id) + 1).sort((a, b) => a - b); const all = ids.length >= pages.length;
  change(ids.length > 1 ? 'delete ' + ids.length + ' pages' : 'delete page', ids, () => {
    for (const id of ids) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); if (Ink.ctl[id]) delete Ink.ctl[id]; }
    if (all) { const f = newPageBlock(); f.pos = 1024; state.blocks.set(f.id, f); Store.saveBlock(state.docId, f, 0); return [f.id]; }
  });
  sortOrder(); clearSel(); renderAll();
  toast((ids.length > 1 ? 'Deleted pages ' + rangeText(nums) : 'Deleted page ' + nums[0]) + (all ? ' — a blank page is left' : ''), 'Undo', undo);
}
function rangeText(nums) { const out = []; for (let i = 0; i < nums.length; i++) { let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++; out.push(j > i ? nums[i] + '–' + nums[j] : String(nums[i])); i = j; } return out.join(', '); }
// the page you're looking at: the one covering the middle of the page area
function pageInView() {
  const pages = ordered().filter(x => x.type === 'page'); const vp = $('scroll'); if (!vp || !pages.length) return 0;
  const r = vp.getBoundingClientRect(); const my = r.top + Math.min(r.height, window.innerHeight - r.top) / 2; let best = 0, bd = Infinity;
  pages.forEach((p, i) => { const e = $('b-' + p.id); if (!e) return; const q = e.getBoundingClientRect(); const d = my < q.top ? q.top - my : my > q.bottom ? my - q.bottom : 0; if (d < bd) { bd = d; best = i; } });
  return best;
}
function deletePagesDialog() {
  const pages = ordered().filter(x => x.type === 'page'); if (!pages.length) return;
  const cur = pageInView() + 1;
  const m = modal('<div class="pdfx"><b>Delete pages</b><p class="hint" style="margin:4px 0 12px">You can undo this.</p>' +
    '<label class="pxr"><span>Pages</span><input data-p="range" value="' + cur + '" placeholder="e.g. 3, 5-8"><small class="hint">of ' + pages.length + '</small></label>' +
    '<div class="pxst hint"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button><button class="btn warn" data-p="go">Delete</button></div></div>');
  const inp = m.querySelector('[data-p="range"]'); setTimeout(() => { inp.focus(); inp.select(); }, 0);
  const st = m.querySelector('.pxst');
  const ids = () => { const v = inp.value.trim(); if (!v || /^all$/i.test(v)) return v ? pages.map(p => p.id) : []; return NBH.parseRange(v, pages.length).map(i => pages[i].id); };
  const show = () => { const n = ids().length; st.textContent = n ? (n === 1 ? '1 page' : n + ' pages') + ' will be deleted' + (n >= pages.length ? ' (a blank page is left)' : '') : 'Type page numbers, e.g. 2 or 4-7'; };
  inp.addEventListener('input', show); show();
  const go = () => { const x = ids(); if (!x.length) { show(); return; } m.remove(); deletePages(x); };
  m.querySelector('[data-p="go"]').addEventListener('click', go);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}
// under each page: + adds a page after it, the bin deletes it
$('blocks').addEventListener('click', e => {
  const btn = e.target.closest('.pgb'); if (!btn) return; e.preventDefault(); e.stopPropagation();
  const el = btn.closest('.blk'); const id = el && el.dataset.id; if (!id) return;
  if (btn.dataset.pg === 'del') deletePages([id]); else addPage(id);
}, true);
// past the last page: a tap, or pulling on, adds a page
window.NBInkPull({ scroll: $('scroll'), after: $('blocks'), on: isInkDoc, full: () => { const l = ordered().filter(x => x.type === 'page').pop(); return !!l && Ink.has(l.ink); }, finger: () => !Ink.penOnly, add: () => addPage() });
$('blocks').addEventListener('mousedown', e => { if (e.target.closest('.pgb')) { e.preventDefault(); e.stopPropagation(); } }, true);
function renderPage(el, b) {
  if (typeof PZ !== 'undefined') PZ.fit(el, b);
  const slot = el.querySelector('.slot'); const pages = ordered().filter(x => x.type === 'page'); const i = pages.indexOf(b);
  if (!slot.querySelector('.drawbox')) {
    slot.innerHTML = Ink.boxHtml(b, 'page edit') + '<div class="pgno"><span class="pgn">' + (i + 1) + '</span><span class="pgact"><button type="button" class="pgb" data-pg="add" title="Add a blank page after this one" aria-label="Add a page after page ' + (i + 1) + '">＋</button><button type="button" class="pgb del" data-pg="del" title="Delete this page (you can undo)" aria-label="Delete page ' + (i + 1) + '">' + TRASH_ICO + '</button></span></div>';
    const c = Ink.wire(el, b.id, 'page'); Ink.watchVis(slot.querySelector('.drawbox'));
    if (c) c.onStroke = (bb) => { const pages = ordered().filter(x => x.type === 'page'); if (!b.ink.img && pages[pages.length - 1] && pages[pages.length - 1].id === b.id && bb.y + bb.h > 0.8 * (b.ink.h || 1100)) addPage(b.id, true); };
    if (c && typeof INK_CUR !== 'undefined') requestAnimationFrame(() => { if (c.box.isConnected) INK_CUR.apply(c.box); });
  } else { const c = Ink.ctl[b.id]; if (c && c.box === slot.querySelector('.drawbox')) c.repaint(); else Ink.paint(slot.querySelector('.drawbox'), Ink.data(b)); const pn = slot.querySelector('.pgn'); if (pn) pn.textContent = i + 1; slot.querySelectorAll('.pgb').forEach(x => x.setAttribute('aria-label', (x.dataset.pg === 'del' ? 'Delete page ' : 'Add a page after page ') + (i + 1))); }
}
// the pictures of the ⋯ menu and of “Convert to typed notes”: what each thing does to the page
const MPIC = (() => { const i = (d) => '<svg viewBox="0 0 40 28" width="40" height="28" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>', p = (x, c) => '<path' + (c ? ' class="' + c + '"' : '') + ' d="' + x + '"/>';
  const page = (x) => '<rect x="' + x + '" y="3" width="17" height="22" rx="2"/>', to = p('M19 14h5M22 11.500l2.500 2.500-2.500 2.500', 'q'), scr = (x) => p('M' + x + ' 11c2-4 4-3 3 0s0 4 2 1 3-3 3 0', 'a'), pen = p('M23 19l1-4 9-9 3 3-9 9z', 'a'), pdf = page(6) + '<text x="14.500" y="16.500">PDF</text>';
  const all = { lines: page(11.5) + p('M12 9h16M12 14h16M12 19h16', 'q'), grid: page(11.5) + p('M12 9h16M12 14h16M12 19h16M16 3.500v21M20 3.500v21M24 3.500v21', 'q'), plain: page(11.5),
    pen: p('M3 22c3-5 5-5 5-1s3 2 5 0', 'a') + p('M12 17l1-4 7-7 3 3-7 7z') + p('M31 5v18M28 8l3-3 3 3M28 20l3 3 3-3', 'q'), neat: p('M4 15c-1-6 4-9 7-8s6 5 4 9-7 6-9 3', 'q') + to + '<circle cx="32" cy="14" r="6" class="a"/>',
    convert: p('M3 17c2-7 5-7 4-1s2 3 4-1 4-3 4 1', 'q') + to + p('M27 8h10M32 8v12M30 20h4', 'a'), add: page(11.5) + p('M20 10v8M16 14h8', 'a'), clear: '<rect x="1.500" y="4" width="15" height="20" rx="2"/>' + scr(5) + to + '<rect x="27" y="4" width="12" height="20" rx="2"/>', delpg: page(11.5) + p('M16.500 10.500l7 7M23.500 10.500l-7 7', 'w'),
    study: page(11.5) + p('M15 8h7', 'a') + p('M18 13h7M18 17h7M18 21h5', 'q') + p('M15.300 13h.01M15.300 17h.01M15.300 21h.01', 'a') + p('M33 3v6M30 6h6', 'a'), fix: page(11.5) + p('M15 8h10M15 19h10', 'q') + p('M15 13.500h5', 'w') + p('M22 13.500l1.500 1.500 3-4', 'a'), exact: scr(3) + p('M18 12h5M18 16h5', 'q') + p('M28 20l4-12 4 12M29.500 16h5'),
    pdf: pdf + pen, export: pdf + p('M31 7v12M27 15l4 4 4-4M26 23h10', 'a'), typed: page(11.5) + p('M16 9h8M20 9v9', 'a'), cmts: p('M8 5h24v14H19l-5 5v-5H8z') + p('M13 10h14M13 14h9', 'q') }; for (const k in all) all[k] = i(all[k]); return all; })();
// rub out everything on a page (a PDF page keeps the PDF)
function clearPage(id) {
  const b = state.blocks.get(id); if (!b || !b.ink) return; const ink = Ink.data(b), all = ink.strokes.slice(), c = Ink.ctl[id]; if (!all.length && !ink.shapes.length) { toast('This page is empty'); return; }
  const op = {}, gone = all.map(s => Ink.boxOfStroke(s)).concat(ink.shapes.map(s => Ink.bboxOf(s, ink))); if (ink.shapes.length) op.sh = [JSON.stringify(Scratch.clean(ink.shapes)), '[]']; if (all.length) op.rm = all.map(s => [0, s]);
  Ink.ix(ink).removeAll(all); ink.shapes = []; op.cm = dropCmts(b, gone); Store.saveBlock(state.docId, b, 600); recordInk('clear page', id, op); if (c) { c.sel.clear(); c.repaint(); Ink.syncBars(); } toast('Page cleared', 'Undo', undo);
}
function inkDocBar() {
  const bar = $('inkdocbar'); const m = state.docs.get(state.docId) || {};
  bar.hidden = !isInkDoc(); document.body.classList.toggle('inkdoc', isInkDoc());
  if (typeof PZ !== 'undefined') PZ.sync();
  if (!isInkDoc()) { placeInkBar(); return; }
  const typed = m.typed && state.docs.get(m.typed) && !state.docs.get(m.typed).trashed;
  // one slim row: drawing tools + full page + the page button (everything you set once per page lives in the menu)
  const pb = (k, ic, t, x) => '<button class="btn ib' + (x && x.on ? ' on' : '') + '" data-pa="' + k + '" title="' + t + '" aria-label="' + t.replace(/ \(.*$/, '') + '"' + (x && x.a || '') + '>' + ic + '</button>', I = NBH.Panel.IC, tile = (k, l, t, c) => '<button class="imt' + (c ? ' ' + c : '') + '" data-pa="' + k + '" title="' + t + '">' + MPIC[k] + l + '</button>';
  bar.innerHTML = '<div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="page">' + pb('undo', Ink.TLIC.undo, 'Undo (⌘Z)') + pb('redo', Ink.TLIC.redo, 'Redo (⇧⌘Z)') + '<span class="vsep"></span>' + Ink.toolsHtml() + '<span class="vsep"></span>' + Ink.toolBtn('cbox', 'Comment on an area: drag a box around it') +
    pb('full', I.big, PZ.full ? 'Leave full screen (Esc)' : 'Full screen (Esc to leave)', { on: PZ.full }) +
    '<span class="imwrap"><button class="btn ib" data-pa="more" title="Paper, pages, zoom and more" aria-label="Paper, pages, zoom and more" aria-haspopup="true"><svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.500 1.800h6l3 3v9.400h-9zM9.500 1.800v3h3M5.800 8h4.400M5.800 10.800h4.400"/></svg></button><div class="inkmore" hidden>' +
      '<div class="imz">' + [['lines', 'Lined'], ['grid', 'Grid'], ['plain', 'Blank']].map(([v, l]) => '<label class="imt" title="' + l + ' paper"><input type="radio" name="inkbg" data-pa="bg" value="' + v + '" aria-label="' + l + ' paper"' + ((m.bg || 'lines') === v ? ' checked' : '') + '>' + MPIC[v] + '</label>').join('') + '</div><div class="img"><label class="imt" title="Only the pen writes; a finger scrolls"><input type="checkbox" data-ia="penonly"' + (Ink.penOnly ? ' checked' : '') + '>' + MPIC.pen + 'Pen only</label>' +
      '<label class="imt" title="Draw a shape, hold still: it turns neat"><input type="checkbox" data-ia="snap"' + (Ink.snapPages ? ' checked' : '') + '>' + MPIC.neat + 'Neat</label>' +
      tile('convert', 'Type up', 'Claude types your pages into a new note') + tile('add', 'Add', 'Add a page') + tile('clear', 'Clear', 'Clear this page (you can undo)') + tile('delpg', 'Delete', 'Delete pages (you can undo)') + tile('pdf', 'Add PDF', 'Put in a PDF to write on') + tile('export', 'Save PDF', 'Save the pages as a PDF') +
      (typed ? tile('typed', 'Typed', 'Open the typed version') : '') + tile('cmts', 'Comments', document.body.classList.contains('nocmts') ? 'Show comments' : 'Hide comments', 'fsonly') + '</div>' +
    '</div></span></div>';
  placeInkBar();
}
// wide windows: the drawing tools sit in the top bar itself (one toolbar row in total); otherwise a slim row above the page
function placeInkBar() {
  const bar = $('inkdocbar'), hdr = document.querySelector('header.bar'), home = $('inkhome'); if (!bar || !hdr || !home) return;
  const toHome = () => { if (bar.parentElement !== home.parentElement || bar.previousElementSibling !== home) home.after(bar); bar.classList.remove('inhdr'); };
  if (!isInkDoc()) { toHome(); return; }
  if (typeof PZ !== 'undefined' && PZ.full) { toHome(); PZ.layout(); return; } // full screen hides the top bar: the tools sit above the page
  if (bar.parentElement !== hdr) $('barTitle').after(bar); bar.classList.add('inhdr');
  if (hdr.scrollWidth > hdr.clientWidth + 1 || hdr.offsetHeight > 54) toHome();
  if (typeof PZ !== 'undefined') PZ.layout();
}
let pibT; window.addEventListener('resize', () => { clearTimeout(pibT); pibT = setTimeout(placeInkBar, 120); });
document.addEventListener('pointerdown', e => { const mm = document.querySelector('#inkdocbar .inkmore'); if (mm && !mm.hidden && !e.target.closest('.imwrap')) mm.hidden = true; }, true);
$('inkdocbar').addEventListener('mousedown', e => { if (!e.target.closest('select,input')) e.preventDefault(); });
$('sideBody').addEventListener('scroll', () => { const sb = $('sideBody'); sb.classList.toggle('scrolled', sb.scrollTop > 2); }, { passive: true });
$('inkdocbar').addEventListener('click', e => {
  const pa = e.target.closest('[data-pa]');
  if (pa && pa.dataset.pa === 'more') { const mm = $('inkdocbar').querySelector('.inkmore'); mm.hidden = !mm.hidden; if (!mm.hidden) { const r = pa.getBoundingClientRect(); const mw = Math.min(mm.offsetWidth || 264, window.innerWidth - 16); mm.style.right = 'auto'; mm.style.maxWidth = (window.innerWidth - 16) + 'px'; mm.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + 'px'; mm.style.top = (r.bottom + 6) + 'px'; mm.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 14) + 'px'; mm.style.overflowY = 'auto'; } return; }
  if (pa && pa.dataset.pa !== 'zi' && pa.dataset.pa !== 'zo' && pa.dataset.pa !== 'zfit') { const mm = $('inkdocbar').querySelector('.inkmore'); if (mm && pa.closest('.inkmore')) mm.hidden = true; }
  if (pa && pa.dataset.pa === 'add') { addPage(); return; }
  if (pa && pa.dataset.pa === 'clear') { const p = ordered().filter(x => x.type === 'page')[pageInView()]; if (p) clearPage(p.id); return; }
  if (pa && pa.dataset.pa === 'delpg') { deletePagesDialog(); return; }
  if (pa && pa.dataset.pa === 'pdf') { pickPrintout(); return; }
  if (pa && pa.dataset.pa === 'zi') { PZ.zoomAt(PZ.z * 1.2); return; }
  if (pa && pa.dataset.pa === 'zo') { PZ.zoomAt(PZ.z / 1.2); return; }
  if (pa && pa.dataset.pa === 'zfit') { PZ.zoomAt(1); return; }
  if (pa && pa.dataset.pa === 'full') { PZ.setFull(!PZ.full); return; }
  if (pa && pa.dataset.pa === 'cmts') { const hide = !document.body.classList.contains('nocmts'); if (hide && Ink.tool === 'cbox') Ink.setTool(Ink.lastInk || 'pen'); setCmtsHidden(hide); inkDocBar(); return; }
  if (pa && pa.dataset.pa === 'undo') { undo(); return; }
  if (pa && pa.dataset.pa === 'redo') { redo(); return; }
  if (pa && pa.dataset.pa === 'export') { NBH.exportInkPdf(); return; }
  if (pa && pa.dataset.pa === 'convert') { convertInkDoc(); return; }
  if (pa && pa.dataset.pa === 'typed') { const m = state.docs.get(state.docId); if (m && m.typed) openDoc(m.typed); return; }
  if (pa) return;
  Ink.onBar(e, $('inkdocbar'), () => { const a = Ink.active; if (a && a.mode === 'page' && document.body.contains(a.box)) return a; const first = ordered().find(x => x.type === 'page'); return first ? Ink.ctl[first.id] : null; });
});
$('inkdocbar').addEventListener('change', e => {
  if (e.target.dataset.pa === 'bg') { const m = state.docs.get(state.docId); if (!m) return; m.bg = e.target.value; Store.saveDoc(m); const ids = ordered().filter(x => x.type === 'page').map(x => x.id); change('paper', ids, () => { for (const id of ids) { const b = state.blocks.get(id); b.ink.bg = m.bg; Store.saveBlock(state.docId, b, 0); } }); renderAll(); }
});
// their area comments on a handwritten page (questions, answers) — context for reading it; a box that runs on from another page counts too
function inkPageNotes(pg) {
  const W = (pg.ink && pg.ink.w) || 1000, H = (pg.ink && pg.ink.h) || 1100, f = v => (Math.round(Math.max(0, Math.min(1, v)) * 100) / 100).toString(); const rows = [];
  const add = (c, g) => { if (!c || !g) return; /* resolved threads too: their question and the answer still explain the page */ const th = [c.text ? (c.who === 'claude' ? 'Claude' : 'Student') + ': ' + c.text : ''].concat((c.replies || []).filter(r => r && r.text && !r.pending).map(r => (r.who === 'claude' ? 'Claude' : 'Student') + ': ' + r.text)).filter(Boolean); if (th.length) rows.push('- area x ' + f(g.x / W) + '–' + f((g.x + g.w) / W) + ', y ' + f(g.y / H) + '–' + f((g.y + g.h) / H) + ': ' + th.join(' / ').replace(/\s+/g, ' ').slice(0, 900)); };
  for (const c of pg.comments || []) add(c, c.region);
  for (const p of ordered()) if (p !== pg && p.type === 'page') for (const c of p.comments || []) for (const m of c.more || []) if (m && m.b === pg.id) add(c, m.region);
  return rows.length ? '\nComment threads the student attached to areas of this page (fractions of the page; their questions and the answers). Use them to read the page correctly and to know what the student was unsure about; don\'t copy the threads into the notes:\n' + rows.join('\n').slice(0, 3500) : '';
}
async function convertInkDoc() {
  const src = state.docs.get(state.docId); if (!src || !isInkDoc()) return;
  const pages = ordered().filter(b => b.type === 'page' && Ink.has(b.ink));
  if (!pages.length) { toast('Write something first'); return; }
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const old = src.typed ? state.docs.get(src.typed) : null; const hasOld = !!(old && !old.trashed);
  // first: how Claude should do it (model, and whether to fix mistakes or type it word for word)
  const opt = await new Promise(res => {
    const d = modal('<div class="cvask"><div class="cvh"><b>Convert to typed notes</b><button class="btn ib" data-x="cancel" title="Cancel (Esc)" aria-label="Cancel">✕</button></div>' +
      '<div class="cvm" role="radiogroup" aria-label="How">' + NBH.INK_MODES.map(([v, l, h]) => '<label class="imt" title="' + esc(NBH.cap1(h)) + '"><input type="radio" name="cvmode" value="' + v + '"' + (inkMode() === v ? ' checked' : '') + '>' + MPIC[v] + l + '</label>').join('') + '</div>' +
      (hasOld ? '<label class="cvold" title="“' + esc(old.title || '') + '” is replaced otherwise; its version history keeps it"><input type="checkbox" name="cvre"> Keep the old typed note too</label>' : '') +
      '<div class="cvf">' + aiModelPicker() + '<span class="grow"></span><button class="btn go" data-cv="go">Convert</button></div></div>');
    let done = false; const fin = v => { if (done) return; done = true; clearInterval(w); res(v); };
    const w = setInterval(() => { if (!d.isConnected) fin(null); }, 250);
    d.querySelector('[data-cv="go"]').addEventListener('click', () => { const mm = d.querySelector('input[name="cvmode"]:checked'); const fix = mm ? mm.value : inkMode(); setInkMode(fix); const pref = aiModelRead(d); const both = d.querySelector('input[name="cvre"]:checked'); d.remove(); fin({ fix, pref, replace: hasOld && !both }); });
    setTimeout(() => { const g = d.querySelector('[data-cv="go"]'); if (g) g.focus(); }, 0);
  });
  if (!opt) return;
  const allPages = ordered().filter(b => b.type === 'page');
  const res = pages.map(() => null); // per page: { blocks } or { err }
  const pn = i => allPages.indexOf(pages[i]) + 1;
  const m = modal('<div style="width:min(460px,calc(100vw - 48px))"><b>Converting to typed notes</b><p class="hint cvst">Reading page ' + pn(0) + '…</p><div class="cvbar"><i style="width:4%"></i></div><p class="hint cvsub"></p><div class="cvbtns" style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" data-cv="stop">Stop — keep pages done</button></div></div>');
  m.addEventListener('click', e => { if (e.target === m && m.dataset.busy) e.stopImmediatePropagation(); }, true); // a stray click beside the box doesn't hide a running conversion
  const st = t => { m.querySelector('.cvst').textContent = t; };
  let cancelled = false, nm = null;
  const textOf = list => list.map(x => x.type === 'math' ? '$$' + (x.text || '') + '$$' : x.type === 'table' ? (x.rows || []).map(r => r.join(' | ')).join('\n') : (x.title ? x.title + ': ' : '') + (x.text || '')).filter(Boolean).join('\n');
  const run = async (idx) => {
    cancelled = false; m.dataset.busy = '1'; m.querySelector('.cvbar').hidden = false; m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-cv="stop">Stop — keep pages done</button>';
    m.querySelector('[data-cv="stop"]').onclick = () => { cancelled = true; st('Stopping after this page…'); };
    let n = 0;
    for (const i of idx) {
      if (cancelled) break;
      st('Reading page ' + pn(i) + (idx.length > 1 ? ' (' + (n + 1) + ' of ' + idx.length + ')' : '') + '…'); m.querySelector('.cvbar i').style.width = (4 + 92 * n / idx.length) + '%'; n++;
      try {
        const blob = await Ink.png(pages[i].ink, 1.4, { keepBg: false });
        const pk = pages[i].ink;
        const printed = pk.img && pk.text ? '\nThis page is a printed PDF page' + (pk.src ? ' (' + pk.src + ')' : '') + ' the student wrote on. Its printed text, to help you read it accurately (type up the printed content only where the student\'s writing depends on it, e.g. a problem statement they answer):\n<<<\n' + String(pk.text).slice(0, 2500) + '\n>>>' : '';
        let pj = i - 1; while (pj >= 0 && !(res[pj] && res[pj].blocks)) pj--; const prevText = pj >= 0 ? textOf(res[pj].blocks) : '';
        const prev = prevText ? '\nFor continuity, the previous page was typed up as (don\'t repeat it; continue its numbering, notation and any unfinished sentence or derivation):\n<<<\n' + prevText.slice(-2500) + '\n>>>' : '';
        const r = await sample('Turn page ' + pn(i) + ' of ' + allPages.length + ' of a student\'s handwritten lecture notes into ' + (opt.fix === 'study' ? 'clean, organized study notes' : 'typed notes') + '.\nCourse: ' + (src.course || 'math/statistics') + '. Notes title: "' + (src.title || '') + '".\n' +
          (opt.fix === 'study' ? 'Organize it well; put' : 'Keep their structure; put') + ' math in $...$ (LaTeX); make clear definitions/theorems/propositions/lemmas/claims/proofs/examples/problems/solutions into boxes of that kind and headings into h2 / h3. A label written above an arrow is \\xrightarrow{label}; a multi-line derivation is ONE math block with \\begin{aligned} … \\end{aligned}, one step per line aligned at = (&=). For each drawing, graph or diagram include {"type":"diagram","bbox":[x0,y0,x1,y1],"caption":"…"} with its region as fractions of the page (0–1), in reading order.\n' +
          inkTranscribeRules(opt.fix) + printed + inkPageNotes(pages[i]) + prev + '\n\n' + NBH.INK_KINDS + '\n' + NBH.BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}', aiModelOpts(opt.pref, { images: [blob] }));
        const j = parseJSONReply(r.text); const out = normBlocks(j.blocks);
        if (!out.length) throw { message: 'empty', parse: 1 };
        for (const x of out) { if (x.type === 'ink') x.ink = x.bbox ? cropInk(pages[i].ink, x.bbox) : null; }
        res[i] = { blocks: out.filter(x => x.type !== 'ink' || (x.ink && Ink.has(x.ink))), partial: !!(j._partial || r.truncated) };
      } catch (e) {
        res[i] = { err: e };
        if (e && NBH.SAMPLE_STOP.has(e.code)) { for (const k of idx) if (!res[k]) res[k] = { err: e, skipped: 1 }; break; } // asking again now won't help: stop, keep what's done
      }
    }
    delete m.dataset.busy; m.querySelector('.cvbar i').style.width = '100%';
  };
  const failedIdx = () => res.map((x, i) => (!x || x.err) ? i : -1).filter(i => i >= 0);
  // the typed note from the per-page results (a page that didn't work is a box saying so, until it is retried)
  const build = async () => {
    const all = [];
    res.forEach((x, i) => {
      if (x && x.blocks) { all.push(...x.blocks); if (x.partial) all.push({ type: 'box', kind: 'warn', title: 'Page ' + pn(i), text: 'Claude’s answer for this page was cut short — the end of the page may be missing; see the handwritten original.' }); }
      else all.push({ type: 'box', kind: 'warn', title: 'Page ' + pn(i), text: (x ? 'Claude couldn’t read this page (' + cvErr(x.err) + ')' : 'This page wasn’t converted (stopped)') + ' — see the handwritten original, or use Convert again.' });
    });
    if (!nm) {
      if (opt.replace) { nm = old; try { await Store.saveVersion(old.id, 'Before re-converting the handwriting', await Store.blocksOf(old.id)); } catch (e) {} }
      else { nm = { id: uid('d'), title: (src.title || 'Handwritten notes') + ' (typed)' + (hasOld ? ' — copy' : ''), course: src.course || '', created: now(), updated: now(), from: src.id }; if (src.section) nm.section = src.section; state.docs.set(nm.id, nm); }
      nm.from = src.id; nm.updated = now(); Store.saveDoc(nm); src.typed = nm.id; Store.saveDoc(src);
    }
    const prior = await Store.blocksOf(nm.id).catch(() => []);
    if (Store.mode === 'db') for (const b of prior) Store.deleteBlock(nm.id, b.id);
    let pos = 1024; const saved = [];
    for (const x of all) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); delete nb.bbox; if (nb.type === 'ink') nb.ink = Object.assign(nb.ink, x.cap ? { cap: x.cap } : {}); delete nb.cap; nb.pos = pos; pos += 1024; Store.saveBlock(nm.id, nb, 0); saved.push(nb); }
    if (Store.mode !== 'db' && Store.local.docs[nm.id]) { Store.local.docs[nm.id].blocks = Object.fromEntries(saved.map(b => [b.id, clone(b)])); Store.persist(); }
    renderSide(); if (state.docId === src.id) { inkDocBar(); const dl = $('dlink'); if (dl) dl.innerHTML = docLinkHtml(); }
    return all;
  };
  const finish = async () => {
    const ok = res.filter(x => x && x.blocks).length, bad = failedIdx();
    if (!ok) { // nothing worked: no empty note, and the handwriting keeps pointing at the old typed version
      const e = (res.find(x => x && x.err) || {}).err;
      st(cancelled ? 'Stopped before any page was done — nothing was created.' : 'Claude couldn’t read any page' + (e ? ' (' + cvErr(e) + ')' : '') + ' — nothing was created.'); m.querySelector('.cvsub').textContent = e && e.code === 'rate_limited' ? 'Wait a minute, then try again.' : '';
      m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-x="cancel">Close</button>' + (cancelled || (e && NBH.SAMPLE_STOP.has(e.code) && e.code !== 'rate_limited' && e.code !== 'session_expired') ? '' : '<button class="btn go" data-cv="retry">Try again</button>');
      const rb = m.querySelector('[data-cv="retry"]'); if (rb) rb.onclick = async () => { await run(bad); finish(); };
      return;
    }
    const all = await build();
    const nfix = opt.fix !== 'exact' ? inkFixCount(all) : 0;
    const msg = (bad.length ? 'Typed version made — ' + ok + ' of ' + pages.length + ' pages' : 'Typed version ' + (opt.replace ? 'replaced' : 'created')) + (nfix ? ' · ' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ' marked ✎' : '');
    if (!bad.length) { m.remove(); toast(msg, 'Open it', () => openDoc(nm.id)); return; }
    const why = [...new Set(bad.map(i => res[i] ? cvErr(res[i].err) : 'stopped'))].join('; ');
    st(msg + '.'); m.querySelector('.cvbar').hidden = true; m.querySelector('.cvsub').textContent = 'Not converted: page' + (bad.length > 1 ? 's ' : ' ') + bad.map(pn).join(', ') + ' (' + why + '). Each has a box in the typed note.';
    m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-x="cancel">Close</button><button class="btn" data-cv="open">Open it</button><button class="btn go" data-cv="retry">Retry ' + (bad.length > 1 ? bad.length + ' pages' : 'page ' + pn(bad[0])) + '</button>';
    m.querySelector('[data-cv="open"]').onclick = () => { m.remove(); openDoc(nm.id); };
    m.querySelector('[data-cv="retry"]').onclick = async () => { await run(bad); finish(); };
  };
  await run(pages.map((_, i) => i));
  finish();
}

// ---------------------------------------------------------------- handwritten notes: zoom, full page, PDF export
// perf: before the visibility watcher has reported, a notebook page far off screen isn't drawn (it is, once it scrolls near)
function inkFarOff(box) { if (!('IntersectionObserver' in window) || !box.closest('.blk-page')) return false; const sc = $('scroll'); if (!sc) return false; const r = box.getBoundingClientRect(), R = sc.getBoundingClientRect(); return r.bottom < R.top - 1600 || r.top > R.bottom + 1600 || r.right < R.left - 1600 || r.left > R.right + 1600; }
var PZ = {
  z: 1, doc: null, full: false, raf: 0, pend: null, // z: 1 = the whole page fits the window, the smallest there is (as in GoodNotes); a note opens like that
  // the pages scroll as one piece; zoomed in, the sheet itself gets wider
  layout() {
    const bd = document.body, ink = isInkDoc(); bd.classList.toggle('inkfull', ink && PZ.full); bd.classList.toggle('pz', ink); bd.style.setProperty('--pz', String(PZ.z)); if (!ink) return;
    const px = (e, ...k) => { const s = getComputedStyle(e); return k.reduce((n, x) => n + (parseFloat(s[x]) || 0), 0); }, sh = $('sheet'), side = PZ.full ? $('cmts').offsetWidth : 0;
    const sc = $('scroll'), room = Math.max(200, sc.clientWidth - px(sh, 'paddingLeft', 'paddingRight') - (side ? side + px(sh, 'columnGap') : 0)), bar = $('inkdocbar'), over = bar && !bar.classList.contains('inhdr') ? bar.offsetHeight + px(bar, 'marginBottom') : 0;
    const tall = Math.max(200, sc.clientHeight - px(sh, 'paddingTop') - over - 14); let wide = 0; PZ.room = [room, tall]; bd.style.setProperty('--pgo', over + 'px'); // (14: a sliver of what comes after the page)
    for (const b of ordered()) { const el = b.type === 'page' && $('b-' + b.id); if (el) wide = Math.max(wide, PZ.fit(el, b)); }
    bd.style.setProperty('--pgm', (wide || room) + 'px'); bd.style.setProperty('--pgw', Math.max(room, wide) + 'px'); bd.style.setProperty('--pgb', room - px($('paper'), 'paddingLeft', 'paddingRight') + 'px'); PZ.corner(); // the widest page; the sheet; the room for the tools above it
  },
  // one page, as wide as it can be and still fit whole; every page passes here when it is put on the screen (renderPage), so also a new one or one that loads late
  fit(el, b) { const k = b.ink || {}, [room, tall] = PZ.room || [0, 0], w = Math.floor(Math.min(room, tall * Math.max(0.5, (k.w || 850) / (k.h || 1100)))) * PZ.z; if (w) el.style.setProperty('--pg1', w + 'px'); return w; },
  // to a page, once it is laid out (a page just made has no height yet)
  go(id) { requestAnimationFrame(() => requestAnimationFrame(() => { const el = $('b-' + id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); })); },
  quick() { const l = []; for (const b of ordered()) if (b.type === 'page') { const c = Ink.ctl[b.id]; if (c && c.box && c.box.isConnected) { if (c.label) c.commitLabel(); l.push([c, c.box.clientWidth]); } } for (const [c, w] of l) Ink.quickScale(c, w); },
  repaint() { for (const b of ordered()) if (b.type === 'page') { const c = Ink.ctl[b.id]; if (c && document.body.contains(c.box)) { if (c.label) c.commitLabel(); c.repaint(); } } },
  // zoomed in: how far, in the corner; a click goes back to the whole page
  corner() {
    let el = $('pzoom'); if (!el) { el = document.createElement('button'); el.id = 'pzoom'; el.type = 'button'; el.title = 'Fit to page (⌘0)'; el.hidden = true; el.addEventListener('mousedown', e => e.preventDefault()); el.addEventListener('click', () => PZ.zoomAt(1)); document.body.appendChild(el); }
    const sc = $('scroll'); el.style.right = Math.round(innerWidth - sc.getBoundingClientRect().left - sc.clientWidth + 12) + 'px';
  },
  label() { const l = $('pzoom'); if (l) { l.hidden = PZ.z <= 1; l.textContent = Math.round(PZ.z * 100) + '%'; l.setAttribute('aria-label', 'Fit to page, now ' + l.textContent); } const f = document.querySelector('#inkdocbar [data-pa="full"]'); if (f) { f.classList.toggle('on', PZ.full); f.title = PZ.full ? 'Leave full screen (Esc)' : 'Full screen — the pages fill the window (Esc to leave)'; } },
  // zoom keeping the point under (cx, cy) in place
  zoomAt(z, cx, cy) {
    z = z < 1.02 ? 1 : Math.min(5, z); const vp = $('scroll'), r0 = vp.getBoundingClientRect(); if (cx == null) { cx = r0.left + vp.clientWidth / 2; cy = r0.top + vp.clientHeight / 3; }
    PZ.pend = { z, cx, cy }; if (PZ.raf) return;
    PZ.raf = requestAnimationFrame(() => {
      PZ.raf = 0; const p = PZ.pend; if (!p) return; PZ.pend = null; const pages = ordered().filter(x => x.type === 'page').map(x => $('b-' + x.id)).filter(Boolean), el = pages.find(e => e.getBoundingClientRect().bottom >= p.cy) || pages[pages.length - 1], q = el && el.getBoundingClientRect();
      PZ.z = p.z; PZ.layout(); PZ.quick(); PZ.label(); if (!el) return;
      const n = el.getBoundingClientRect(), s = n.width / (q.width || 1); vp.scrollLeft += n.left + (p.cx - q.left) * s - p.cx; vp.scrollTop += n.top + (p.cy > q.top ? (p.cy - q.top) * s : p.cy - q.top) - p.cy;
    });
  },
  // full screen: the pages fill the window (top bar, notes list and comments hidden; the drawing tools stay). Uses the browser's
  // real full screen when the page is allowed to; inside an embed that forbids it, the same layout simply covers the window.
  setFull(on) { if (on === PZ.full) return; const at = PZ.anchor(); const mm = document.querySelector('#inkdocbar .inkmore'); if (mm) mm.hidden = true; closePops();
    // (full screen keeps the comments column: area comments and their cards work there too)
    PZ.full = on; if (on) PZ.enterFs(); else PZ.exitFs(); placeInkBar(); PZ.layout(); PZ.repaint(); PZ.label(); PZ.restore(at); window.dispatchEvent(new Event('resize')); requestAnimationFrame(() => { PZ.layout(); PZ.restore(at); if (typeof layoutCmts === 'function') layoutCmts(); }); },
  // the page you're on and how far down it you are, so a change of layout (full screen, window size) doesn't lose your place
  anchor() { const bl = $('scroll'); const pages = ordered().filter(x => x.type === 'page'); const p = pages[pageInView()]; const el = p && $('b-' + p.id); if (!bl || !el) return null; const r = bl.getBoundingClientRect(), q = el.getBoundingClientRect(); return { id: p.id, f: (r.top - q.top) / (q.height || 1), x: bl.scrollWidth > bl.clientWidth ? (bl.scrollLeft + bl.clientWidth / 2) / bl.scrollWidth : null }; },
  restore(a) { const bl = $('scroll'), el = a && $('b-' + a.id); if (!bl || !el) return; const r = bl.getBoundingClientRect(), q = el.getBoundingClientRect(); bl.scrollTop += q.top + a.f * q.height - r.top; if (a.x != null) bl.scrollLeft = a.x * bl.scrollWidth - bl.clientWidth / 2; },
  fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; },
  enterFs() { const de = document.documentElement; if (PZ.fsEl()) return; try { const r = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen ? de.webkitRequestFullscreen() : null; if (r && r.catch) r.catch(() => {}); } catch (e) {} },
  exitFs() { if (!PZ.fsEl()) return; try { const r = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen ? document.webkitExitFullscreen() : null; if (r && r.catch) r.catch(() => {}); } catch (e) {} },
  sync() { if (PZ.doc !== state.docId) { PZ.doc = state.docId; PZ.z = 1; } if (!isInkDoc() && PZ.full) { PZ.full = false; PZ.exitFs(); } PZ.layout(); PZ.label(); if (typeof NBH.TZ !== 'undefined') NBH.TZ.apply(); if (isInkDoc()) requestAnimationFrame(() => PZ.layout()); }
};
// (small steps add up, also from the whole page, where a zoom this near to 1 is still 1)
let pzL = 0, pzLt = 0; const pzW = d => { const t = performance.now(), z = PZ.pend ? PZ.pend.z : PZ.z; if (z > 1 || t - pzLt > 300) pzL = Math.log(z); pzLt = t; pzL = Math.max(0, pzL + d); return Math.exp(pzL); };
$('scroll').addEventListener('wheel', e => { if (!isInkDoc() || !(e.ctrlKey || e.metaKey) || e.target.closest('.rpanel,.modal')) return; e.preventDefault(); const d = Math.max(-20, Math.min(20, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1))); PZ.zoomAt(pzW(-d * 0.01), e.clientX, e.clientY); }, { passive: false });
let pzG = 1; $('scroll').addEventListener('gesturestart', e => { if (!isInkDoc()) return; e.preventDefault(); pzG = PZ.z; });
$('scroll').addEventListener('gesturechange', e => { if (!isInkDoc()) return; e.preventDefault(); PZ.zoomAt(pzG * e.scale, e.clientX, e.clientY); });
// two fingers tapped on a drawing, not dragged or held: undo. On the window, so that it sees them before the pinch below does
{ const on = new Map(); let t0 = 0, ok = false;
  window.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch') { ok = false; return; } if (!on.size) { t0 = performance.now(); ok = true; }
    on.set(e.pointerId, [e.clientX, e.clientY]); if (on.size > 2 || Ink.palm(e) || !e.target.closest('.drawbox.edit') || performance.now() - t0 > 200) ok = false; if (on.size === 2 && ok) ok = 2; }, true);
  window.addEventListener('pointermove', e => { const p = ok && on.get(e.pointerId); if (p && Math.hypot(e.clientX - p[0], e.clientY - p[1]) > 12) ok = false; }, true);
  window.addEventListener('pointercancel', e => { on.delete(e.pointerId); ok = false; }, true);
  window.addEventListener('pointerup', e => { if (!on.delete(e.pointerId) || on.size) return; const go = ok === 2 && performance.now() - t0 < 350; ok = false; if (!go) return; penTally.undone++;
    const scr = !!e.target.closest('.scrpad'), n = state.undo.length; setTimeout(() => { if (scr) Scratch.undo(-1); else undo(); if (scr || state.undo.length < n) toast('Undone', 'Redo', () => { if (scr) Scratch.undo(1); else redo(); }); }, 0); }, true); }
// two-finger pinch on a tablet
const pzT = new Map(); let pzPinch = null;
document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'pen' && pzT.size) { pzT.clear(); pzPinch = null; }
  if (e.pointerType !== 'touch' || !isInkDoc() || !e.target.closest('#blocks') || Ink.palm(e)) return;
  pzT.set(e.pointerId, [e.clientX, e.clientY]);
  if (pzT.size === 2) { const [a, b] = [...pzT.values()]; pzPinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: PZ.z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; for (const c of Object.values(Ink.ctl)) if (c && c.cancel) c.cancel(); e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('pointermove', e => {
  if (!pzPinch || !pzT.has(e.pointerId)) return; pzT.set(e.pointerId, [e.clientX, e.clientY]); e.stopPropagation();
  const [a, b] = [...pzT.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const sc = $('scroll'); sc.scrollLeft -= m[0] - pzPinch.m[0]; sc.scrollTop -= m[1] - pzPinch.m[1]; pzPinch.m = m;
  PZ.zoomAt(pzPinch.z0 * d / pzPinch.d0, m[0], m[1]);
}, true);
const pzUp = e => { if (!pzT.has(e.pointerId)) return; pzT.delete(e.pointerId); if (pzT.size < 2) pzPinch = null; };
document.addEventListener('pointerup', pzUp, true); document.addEventListener('pointercancel', pzUp, true);
document.addEventListener('keydown', e => {
  if (!isInkDoc() || !(e.metaKey || e.ctrlKey) || e.altKey || e.target.closest('input,textarea,[contenteditable="true"],.dlabel-wrap')) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); PZ.zoomAt(PZ.z * 1.2); } else if (e.key === '-') { e.preventDefault(); PZ.zoomAt(PZ.z / 1.2); } else if (e.key === '0') { e.preventDefault(); PZ.zoomAt(1); }
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !isInkDoc()) return; const mm = document.querySelector('#inkdocbar .inkmore:not([hidden])'); if (!mm && !document.querySelector('.menu,.pop.shpgrid')) return;
  if (mm) mm.hidden = true; closePops(); e.preventDefault(); e.stopPropagation(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && PZ.full && isInkDoc() && !document.querySelector('.modal') && !(Ink.active && Ink.active.sel && Ink.active.sel.size) && !e.target.closest('input,textarea,.dlabel-wrap')) PZ.setFull(false); });
const pzFsChange = () => { const on = !!PZ.fsEl(); document.body.classList.toggle('fsapi', on); if (on) PZ.fsApi = true; else if (PZ.fsApi) { PZ.fsApi = false; if (PZ.full) PZ.setFull(false); } if (PZ.full) requestAnimationFrame(() => { PZ.layout(); if (typeof layoutCmts === 'function') layoutCmts(); }); };
document.addEventListener('fullscreenchange', pzFsChange); document.addEventListener('webkitfullscreenchange', pzFsChange);
// the window or a panel changed the room for the pages (not the keyboard on the screen: it would shrink the page under the pen)
if (typeof ResizeObserver !== 'undefined') { let w0 = 0, h0 = 0, raf = 0; new ResizeObserver(() => { const bl = $('scroll'), w = bl.clientWidth, h = bl.clientHeight, typing = /^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName || '') && matchMedia('(pointer:coarse)').matches; if (Math.abs(w - w0) < 2 && (Math.abs(h - h0) < 2 || typing)) return; w0 = w; h0 = h;
  cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!isInkDoc()) return; const at = PZ.anchor(); PZ.layout(); PZ.quick(); PZ.restore(at); if (typeof layoutCmts === 'function') layoutCmts(); }); }).observe($('scroll')); }
// an area comment you can't see (full screen hides the comments): drop it if nothing was written in it
function inkDropEmptyCmt() {
  const cid = state.editingCmt; if (!cid) return; for (const b of state.blocks.values()) { const c = (b.comments || []).find(x => x.id === cid);
    if (!c) continue; const ta = [...document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-ctext]')].find(x => x.value); const draft = (ta && ta.value) || (typeof cmtDrafts !== 'undefined' && cmtDrafts['e:' + cid]) || '';
    if (c.region && !(c.text || '').trim() && !(c.replies || []).length && !String(draft).trim()) { b.comments = b.comments.filter(x => x !== c); state.editingCmt = null; if (state.activeCmt === cid) state.activeCmt = null; Store.saveBlock(state.docId, b, 0); if (typeof refreshCmtCards === 'function') refreshCmtCards(b); } return; }
}
// ---------------------------------------------------------------- scratch paper: draw / type beside the notes, kept per lecture, insert when useful
const SCR_PAGE = 1300;
const Scratch = {
  docId: null, b: null, text: '', hist: [], hi: -1, t: 0, dirty: false,
  clean(ink) { return JSON.parse(JSON.stringify(ink, (k, v) => k.startsWith('_') ? undefined : v)); },
  async load() {
    const docId = state.docId; let d = null;
    try { if (Store.mode === 'db') { const x = await Store.db.doc('docs/' + docId + '/chat/scratch').get(); d = x.exists ? plainData(x) : null;
        const nx = (d && d.ink && d.ink.nx) || 0; this.snx = nx; this.ssig = [];
        for (let i = 1; i <= nx; i++) { const c = await Store.db.doc('docs/' + docId + '/chat/scratch-' + i).get(); const part = c.exists ? (plainData(c).strokes || []) : []; this.ssig[i] = chunkSig(part); d.ink.strokes = (d.ink.strokes || []).concat(part); }
        if (d && d.ink) delete d.ink.nx; } else d = JSON.parse(lsGet('nb.scratch.' + docId) || 'null'); } catch (e) {}
    if (this.b) delete Ink.ext[this.b.id];
    this.docId = docId; this.text = (d && d.text) || '';
    this.b = { id: 'scratch-' + docId, type: 'ink', ink: (d && d.ink) || { w: 1000, h: 1300, bg: 'grid', strokes: [], shapes: [] }, _save: () => this.changed() };
    Ink.ext[this.b.id] = this.b; this.hist = [this.snapInk()]; this.hi = 0;
  },
  // whiteboard: the board grows by itself when you write near the right or bottom edge
  grow() {
    const ink = this.b && this.b.ink; if (!ink) return false; let x1 = 0, y1 = 0; const S = ink.strokes || [];
    for (let i = Math.max(0, S.length - 3); i < S.length; i++) { const bb = Ink.bboxOf(S[i], ink); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); }
    for (const sh of ink.shapes || []) { x1 = Math.max(x1, (sh.x || 0) + (sh.w || 0), sh.x1 || 0, sh.x2 || 0); y1 = Math.max(y1, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0); }
    let g = false; if (y1 > (ink.h || 1300) - 220) { ink.h = Math.ceil(y1 + 700); g = true; } if (x1 > (ink.w || 1000) - 120) { ink.w = Math.ceil(x1 + 400); g = true; }
    return g;
  },
  // undo history without serialising the whole board each stroke: strokes are copied shallowly (their point strings are shared)
  snapInk() { const { strokes, ...rest } = this.b.ink; return { s: (strokes || []).map(window.NBInkIndex.kept), o: JSON.stringify(this.clean(rest)) }; },
  sameInk(a, b) { if (!a || !b || a.o !== b.o || a.s.length !== b.s.length) return false; for (let i = 0; i < a.s.length; i++) { const x = a.s[i], y = b.s[i]; if (x !== y && (x.z !== y.z || x.c !== y.c || x.w !== y.w || x.t !== y.t || x.p !== y.p)) return false; } return true; },
  fromSnap(v) { return Object.assign(JSON.parse(v.o), { strokes: v.s.map(x => Object.assign({}, x, x.p ? { p: x.p.slice() } : {})) }); },
  changed() { // after every stroke / edit: remember it for undo, save soon
    if (this.grow()) this.resized();
    const v = this.snapInk(); if (!this.sameInk(v, this.hist[this.hi])) { this.hist.length = this.hi + 1; this.hist.push(v); if (this.hist.length > 60) this.hist.shift(); this.hi = this.hist.length - 1; }
    this.dirty = true; clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 900);
  },
  flush() {
    clearTimeout(this.t); if (!this.dirty || !this.b || !this.docId) return; this.dirty = false;
    const docId = this.docId, sn = this.snapInk(), data = { ink: Object.assign(JSON.parse(sn.o), { strokes: sn.s }), text: this.text, updated: now() };
    try { if (Store.mode === 'db') { // a big board is saved in chunks (each saved record is limited in size); only changed chunks are written
        const S = data.ink.strokes || []; const nx = S.length > INK_CHUNK ? Math.ceil(S.length / INK_CHUNK) - 1 : 0; const old = this.snx || 0; const sig = this.ssig || (this.ssig = []); const w = [];
        for (let i = 1; i <= nx; i++) { const part = S.slice(i * INK_CHUNK, (i + 1) * INK_CHUNK); const sg = chunkSig(part); if (sig[i] === sg && i <= old) continue; sig[i] = sg; w.push(() => Store.db.doc('docs/' + docId + '/chat/scratch-' + i).set({ strokes: part })); }
        for (let i = nx + 1; i <= old; i++) { sig[i] = undefined; w.push(() => Store.db.doc('docs/' + docId + '/chat/scratch-' + i).delete()); }
        this.snx = nx; const head = Object.assign({}, data, { ink: Object.assign({}, data.ink, { strokes: S.slice(0, INK_CHUNK), nx }) });
        Store.write('scratch:' + docId, async () => { try { for (const f of w) await f(); await Store.db.doc('docs/' + docId + '/chat/scratch').set(head); } catch (e) { this.ssig = []; throw e; } }); } else lsSet('nb.scratch.' + docId, JSON.stringify(this.clean(data))); } catch (e) { toast('Couldn’t save the scratch paper'); }
  },
  undo(dir) { const j = this.hi + dir; if (j < 0 || j >= this.hist.length) return; this.hi = j; this.b.ink = this.fromSnap(this.hist[j]); const c = Ink.ctl[this.b.id]; if (c) { c.sel.clear(); c.repaint(); } this.dirty = true; this.flush(); },
  empty() { const k = this.b && this.b.ink; return !k || (!(k.strokes || []).length && !(k.shapes || []).length); },
  render(host) {
    if (!state.docId) { host.innerHTML = '<p class="hint" style="padding:12px">Open a note first.</p>'; return; }
    if (this.docId !== state.docId || !this.b) { host.innerHTML = '<p class="hint" style="padding:12px">Loading…</p>'; this.flush(); this.load().then(() => { if (NBH.Panel.scr) this.render($('rbody2')); }); return; }
    const ink = this.b.ink; if (Ink.tool === 'cbox') { try { Ink.setTool('pen'); } catch (e) {} }
    const b = (k, ic, t) => '<button class="btn ib" data-sc="' + k + '" title="' + t + '" aria-label="' + t + '">' + ic + '</button>', I = NBH.Panel.IC;
    host.innerHTML = '<div class="scr"><div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="block">' + Ink.toolsHtml() + '</div>' +
      '<div class="scrpad">' + Ink.boxHtml(this.b, 'edit') + '</div>' +
      '<div class="scrrow">' + b('undo', I.undo, 'Undo') + b('redo', I.redo, 'Redo') + '<span class="vsep"></span><span class="scrzoom"><button class="btn ib" data-sz="-" title="Zoom out (Ctrl + scroll, or pinch)" aria-label="Zoom out">−</button><button class="btn ib" data-sz="0" title="Back to 100%">' + Math.round(this.z * 100) + '%</button><button class="btn ib" data-sz="+" title="Zoom in" aria-label="Zoom in">+</button></span>' +
      '<button class="btn ib" data-sc="more" title="More" aria-label="More" aria-haspopup="true">⋯</button><span class="grow"></span><button class="btn go" data-sc="ins" title="Copy the drawing into your notes, after the block you’re in">Put in notes</button></div></div>';
    const wrap = host.querySelector('.scr'); Ink.wire(wrap, this.b.id, 'block');
    this.applyZoom(wrap);
    wrap.querySelector('.scrzoom').addEventListener('click', e => { const k = e.target.closest('[data-sz]'); if (!k) return; const v = k.dataset.sz; this.zoomTo(wrap, v === '0' ? 1 : this.z * (v === '+' ? 1.25 : 0.8)); });
    const pad = wrap.querySelector('.scrpad');
    // short scratch area (under the reading / chat): one-row toolbar and no footnote, so the board keeps most of the height
    const tight = () => wrap.classList.toggle('tight', wrap.clientHeight > 0 && wrap.clientHeight < 560); tight(); if (window.ResizeObserver) { if (this.ro2) this.ro2.disconnect(); this.ro2 = new ResizeObserver(tight); this.ro2.observe(wrap); }
    if (window.ResizeObserver) { let pw0 = 0, ph0 = 0, rq = 0; if (this.ro) this.ro.disconnect(); this.ro = new ResizeObserver(() => { if (Math.abs(pad.clientWidth - pw0) < 2 && Math.abs(pad.clientHeight - ph0) < 2) return; const first = !pw0; pw0 = pad.clientWidth; ph0 = pad.clientHeight; if (first || this.gz) return; cancelAnimationFrame(rq); rq = requestAnimationFrame(() => this.resized()); }); this.ro.observe(pad); }
    pad.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); e.stopPropagation(); const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; this.zoomLive(wrap, this.liveZ() * Math.exp(-d * 0.0022), e.clientX, e.clientY); clearTimeout(this.gzT); this.gzT = setTimeout(() => this.zoomCommit(wrap), 160); }, { passive: false });
    let g0 = 1; pad.addEventListener('gesturestart', e => { e.preventDefault(); g0 = this.z; }); pad.addEventListener('gesturechange', e => { e.preventDefault(); this.zoomLive(wrap, g0 * e.scale, e.clientX, e.clientY); }); pad.addEventListener('gestureend', e => { e.preventDefault(); this.zoomCommit(wrap); });
    pad.addEventListener('pointerdown', () => { if (this.gz) this.zoomCommit(wrap); }, true);
    let pin = null; const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    pad.addEventListener('touchstart', e => { if (e.touches.length >= 2) { pin = { d: dist(e.touches), z: this.z }; const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = true; const c = Ink.ctl[this.b.id]; if (c && c.cancel) c.cancel(); } }, { passive: true });
    pad.addEventListener('touchmove', e => { if (!pin || e.touches.length !== 2) return; e.preventDefault(); const t = e.touches; this.zoomLive(wrap, pin.z * dist(t) / pin.d, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2); }, { passive: false });
    pad.addEventListener('touchend', e => { if (e.touches.length < 2) { if (pin) this.zoomCommit(wrap); pin = null; } if (!e.touches.length) { const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = false; } });
    pad.addEventListener('touchcancel', () => { if (pin) this.zoomCommit(wrap); pin = null; const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = false; });
    wrap.addEventListener('click', e => {
      const k = e.target.closest('[data-sc]'); if (!k) return; const a = k.dataset.sc;
      if (a === 'undo') this.undo(-1); if (a === 'redo') this.undo(1); if (a === 'ins') this.insert();
      if (a === 'more') openMenu(k, [{ html: 'Put in notes as an aside', fn: () => this.insert(true) }, ...NBH.INK_MODES.map(([v, l, h]) => ({ html: l + '<small>' + h + '</small>', fn: () => { setInkMode(v); this.convert('type'); } })), { html: 'Tidy into a diagram<small>replaces the sketch</small>', fn: () => this.convert('diagram') }, { sep: true },
        { html: 'More room below', fn: () => { this.b.ink.h = (this.b.ink.h || 1300) + SCR_PAGE; this.changed(); this.resized(); pad.scrollTo({ top: pad.scrollHeight, behavior: 'smooth' }); } }, ...Ink.setupItems(this.b.ink, v => { this.b.ink.bg = v; lsSet('nb.inkbg', v); this.changed(); this.resized(); }), { sep: true }, { html: '<span style="color:var(--k-warn)">Clear</span>', fn: () => this.clear() }]);
    });
  },
  clear() {
    if (this.empty()) return; const old = { ink: this.clean(this.b.ink), text: this.text };
    this.b.ink = { w: 1000, h: 1300, bg: this.b.ink.bg || 'grid', strokes: [], shapes: [] }; this.changed(); this.render($('rbody2'));
    toast('Scratch paper cleared', 'Undo', () => { this.b.ink = old.ink; this.text = old.text; this.changed(); if (NBH.Panel.scr) this.render($('rbody2')); });
  },
  z: Math.max(0.5, Math.min(4, +(lsGet('nb.scrz') || 1) || 1)),
  // board width: fits the side panel at 100%; full screen keeps the same scale (more of the board visible, not bigger)
  baseW: 0,
  boxW(keep) { if (!keep) this.fill(); const w = (this.b && (this.b.ink._vw || this.b.ink.w)) || 1000; return document.body.classList.contains('scrfull') && this.baseW ? (this.z * this.baseW * w / 1000) + 'px' : (this.z * 100 * w / 1000) + '%'; },
  // a whiteboard has no page edge: the board always reaches at least the edges of the window you're looking through
  fill(zz) {
    const ink = this.b && this.b.ink, pad = document.querySelector('#rbody2 .scrpad'); if (!ink || !pad || !pad.clientWidth) return;
    const cs = getComputedStyle(pad); const pw = pad.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), ph = pad.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    const base = document.body.classList.contains('scrfull') && this.baseW ? this.baseW : pw; const u = (zz || this.z) * base / 1000; if (!(u > 0)) return;
    ink._vw = Math.max(ink.w || 1000, Math.ceil(pw / u)); ink._vh = Math.max(ink.h || 1300, Math.ceil(ph / u));
  },
  resized() { const box = document.querySelector('#rbody2 .scrpad .drawbox'); if (box) box.style.width = this.boxW(); const c = this.b && Ink.ctl[this.b.id]; if (c) c.repaint(); },
  applyZoom(wrap) { const box = wrap.querySelector('.scrpad .drawbox'); if (!box) return; box.style.width = this.boxW(); const c = Ink.ctl[this.b.id]; if (c) Ink.quickScale(c); const l = wrap.querySelector('[data-sz="0"]'); if (l) l.textContent = Math.round(this.z * 100) + '%'; },
  // pinch / trackpad zoom: while the fingers move, the board is only scaled on the graphics card (no relayout, no redraw);
  // when the gesture ends it is laid out at the new size once and redrawn sharp
  gz: null, gzT: 0,
  liveZ() { return this.gz ? this.gz.z : this.z; },
  zoomLive(wrap, z, cx, cy) {
    z = Math.max(0.5, Math.min(4, z)); const pad = wrap.querySelector('.scrpad'), box = pad && pad.querySelector('.drawbox'); if (!box) return;
    let g = this.gz; if (!g) { const ink = this.b.ink, k0 = box.offsetWidth / (ink._vw || ink.w || 1000); this.fill(0.5); box.style.width = this.boxW(true); box.style.height = (ink._vh || ink.h) * k0 + 'px'; // room to zoom all the way out without ever showing an edge (no redraw needed)
      const br = box.getBoundingClientRect(), pr = pad.getBoundingClientRect(), cs = getComputedStyle(pad);
      const pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0, prr = parseFloat(cs.paddingRight) || 0, pb = parseFloat(cs.paddingBottom) || 0;
      g = this.gz = { z0: this.z, z, br, p: [cx - br.left, cy - br.top], c: [cx, cy], box, cl: pr.left + pad.clientLeft + pl, ct: pr.top + pad.clientTop + pt, iw: pad.clientWidth - pl - prr, ih: pad.clientHeight - pt - pb }; box.style.transformOrigin = '0 0'; box.style.willChange = 'transform'; }
    g.z = z; g.c = [cx, cy]; const pos = this.gzPos(g); box.style.transform = 'translate(' + (pos[0] - g.br.left) + 'px,' + (pos[1] - g.br.top) + 'px) scale(' + (z / g.z0) + ')';
    const l = wrap.querySelector('[data-sz="0"]'); if (l) l.textContent = Math.round(z * 100) + '%';
  },
  zoomCommit(wrap) {
    clearTimeout(this.gzT); const g = this.gz; if (!g) return; this.gz = null; const box = g.box; const pad = wrap.querySelector('.scrpad');
    box.style.transform = ''; box.style.willChange = ''; if (!pad || !box.isConnected) return;
    const z = Math.max(0.5, Math.min(4, Math.round(g.z * 100) / 100));
    this.z = z; lsSet('nb.scrz', String(z)); this.applyZoom(wrap);
    g.z = z; const pos = this.gzPos(g); const b1 = box.getBoundingClientRect(); pad.scrollLeft += b1.left - pos[0]; pad.scrollTop += b1.top - pos[1];
  },
  // where the board's corner goes for the zoom being shown: under your fingers, but only where scrolling can actually put it
  // (a board smaller than the panel sits centred / at the top) — so letting go never jumps
  gzPos(g) {
    const sc = g.z / g.z0, W = g.br.width * sc, H = g.br.height * sc;
    let L = g.c[0] - g.p[0] * sc, T = g.c[1] - g.p[1] * sc;
    if (W <= g.iw) L = g.cl + (g.iw - W) / 2; else L = Math.min(g.cl, Math.max(g.cl - (W - g.iw), L));
    if (H <= g.ih) T = g.ct; else T = Math.min(g.ct, Math.max(g.ct - (H - g.ih), T));
    return [L, T];
  },
  zoomTo(wrap, z, cx, cy) {
    if (this.gz) this.zoomCommit(wrap);
    z = Math.max(0.5, Math.min(4, Math.round(z * 100) / 100)); if (z === this.z) return;
    const pad = wrap.querySelector('.scrpad'), box = pad.querySelector('.drawbox'); const pr = pad.getBoundingClientRect();
    if (cx == null) { cx = pr.left + pr.width / 2; cy = pr.top + pr.height / 3; }
    const b0 = box.getBoundingClientRect(); const fx = (cx - b0.left) / b0.width, fy = (cy - b0.top) / b0.height;
    this.z = z; lsSet('nb.scrz', String(z)); this.applyZoom(wrap);
    const b1 = box.getBoundingClientRect(); pad.scrollLeft += (b1.left + fx * b1.width) - cx; pad.scrollTop += (b1.top + fy * b1.height) - cy;
  },
  // ✦ Convert: Claude reads the scratch drawing (as a picture)
  async convert(mode) {
    if (this.empty()) { toast('Draw something first'); return; }
    if (this._busy) { toast('Claude is still reading the last one…'); return; } // a double trigger used to insert the text twice
    const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
    this._busy = true; const ttl = document.querySelector('.rscr .rhead b'); if (ttl) ttl.textContent = mode === 'type' ? 'Reading your handwriting…' : 'Redrawing…';
    try { await this._convert(sample, mode); } finally { this._busy = false; if (ttl) ttl.textContent = 'Scratch paper'; }
  },
  async _convert(sample, mode) {
    const ink = this.clean(this.b.ink); let maxY = 0;
    for (const st of ink.strokes || []) { const p = sPts(st); for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, p[i]); }
    for (const sh of ink.shapes || []) maxY = Math.max(maxY, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0);
    ink.h = Math.max(160, Math.min(ink.h || 1300, Math.ceil(maxY + 40))); ink.bg = 'plain';
    toast(mode === 'type' ? 'Claude is reading your handwriting…' : 'Claude is redrawing the sketch…');
    try {
      const blob = await Ink.png(ink, 1.4); const m = state.docs.get(state.docId) || {};
      const after0 = selIds().pop() || state.order[state.order.length - 1];
      const ctx = 'Course: ' + (m.course || 'math/statistics') + '. Notes: ' + (m.title || '') + '.' + (mode === 'type' && after0 ? prevBlocksText(after0, 2, true) : '');
      if (mode === 'type') {
        const fix = inkMode();
        const r = await sample('Type up this handwritten scratch work from a student as typed notes, inline math in $...$ (LaTeX). ' + (fix === 'study' ? '' : 'Don\'t solve or continue it. ') + 'Skip drawings.\n' + inkTranscribeRules(fix) + '\n' + ctx + '\n\n' + NBH.INK_KINDS + '\n' + NBH.BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}', aiModelOpts(aiModelPref(), { images: [blob] }));
        const tag = { aside: { t: now(), by: 'scratch' } }; let list = null;
        try { const j = parseJSONReply(r.text); if (j && Array.isArray(j.blocks)) list = normBlocks(j.blocks, tag).filter(x => x.type !== 'ink'); } catch (e) {}
        if (!list) { const t = normClaude(String(r.text || '').replace(/^```[a-z]*\s*|\s*```$/g, '').trim()); list = t ? [Object.assign({ type: 'p', text: t }, tag)] : []; } // (an answer that isn't JSON: its text, as before)
        if (!list.length) throw { code: 'empty' }; const nfix = fix ? inkFixCount(list) : 0;
        if (state.editing) stopEdit(); const after = selIds().pop() || state.order[state.order.length - 1]; const made = insertBlocksAfter(after, list, 'typed scratch'); if (made[0]) jumpTo(made[0]);
        toast('Typed it out into your notes' + (nfix ? ' · ' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ' marked ✎' : ''), 'Undo', undo);
      } else {
        const r = await sample('Redraw the diagram in this image as a clean, simple vector diagram (boxes, circles, arrows, labels, axes/curves). Keep the meaning and layout; drop smudges and stray marks. Labels: plain words with math in $...$.\n' + ctx + '\n\n' + NBH.DIAGRAM_SCHEMA + '\nReply with only JSON: {"type":"diagram","height":H,"shapes":[…]}', { modelTier: 'default', images: [blob] });
        const d = parseJSONReply(r.text); if (!d || !d.shapes || !d.shapes.length) throw { code: 'empty' };
        const nk = inkFromDiagram(d); nk.bg = this.b.ink.bg || 'grid'; nk.h = Math.max(nk.h || 0, this.b.ink.h || 1300);
        this.b.ink = nk; this.changed(); if (NBH.Panel.scr) this.render($('rbody2'));
        toast('Tidied into a diagram — ↶ brings your sketch back');
      }
    } catch (e) { toast(e && e.code && e.code !== 'empty' ? NBH.cap1(cvErr(e)) + '.' : 'Claude’s answer didn’t come back in a usable form — try again.'); }
  },
  insert(asAside) {
    if (this.empty()) { toast('Nothing on the scratch paper yet'); return; }
    if (state.editing) stopEdit();
    const list = [];
    if (!this.empty()) {
      const ink = this.clean(this.b.ink); let maxY = 0;
      for (const st of ink.strokes || []) { const p = sPts(st); for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, p[i]); }
      for (const sh of ink.shapes || []) maxY = Math.max(maxY, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0);
      ink.h = Math.max(160, Math.min(ink.h || 1300, Math.ceil(maxY + 40))); ink.ih = ink.h;
      list.push({ type: 'ink', ink, cap: '' });
    }
    const t = now(); if (asAside) list.forEach(x => x.aside = { t, by: 'scratch' });
    const after = selIds().pop() || state.order[state.order.length - 1];
    const made = insertBlocksAfter(after, list, 'insert scratch'); if (made[0]) jumpTo(made[0]);
    toast('Inserted into your notes — the scratch paper is unchanged', 'Undo', undo);
  }
};
// Ctrl/⌘ + scroll or pinch over the side panel never zooms the whole page; over the scratch paper it zooms the scratch paper
$('rpanel').addEventListener('wheel', e => { if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented) { e.preventDefault(); const w = e.target.closest && e.target.closest('#rbody2 .scr'); if (w && NBH.Panel.scr) { const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; Scratch.zoomLive(w, Scratch.liveZ() * Math.exp(-d * 0.0022), e.clientX, e.clientY); clearTimeout(Scratch.gzT); Scratch.gzT = setTimeout(() => Scratch.zoomCommit(w), 160); } } }, { passive: false });
['gesturestart', 'gesturechange'].forEach(t => $('rpanel').addEventListener(t, e => e.preventDefault()));
let overScr = false; $('rpanel').addEventListener('pointerover', e => { overScr = !!(e.target.closest && e.target.closest('#rbody2')); }); $('rpanel').addEventListener('pointerleave', () => { overScr = false; });
document.addEventListener('keydown', e => { // Ctrl/⌘ + − 0 while working on the scratch paper zoom it, not the notes
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !NBH.Panel.scr || !/^[=+\-_0]$/.test(e.key)) return;
  const ae = document.activeElement; const inScr = (ae && ae.closest && ae.closest('#rbody2')) || overScr; if (!inScr) return;
  const w = document.querySelector('#rbody2 .scr'); if (!w) return; e.preventDefault(); e.stopImmediatePropagation();
  Scratch.zoomTo(w, e.key === '0' ? 1 : Scratch.z * (e.key === '-' || e.key === '_' ? 0.8 : 1.25));
}, true);

// what app.js may use of this file
return {
  INK_CHUNK, chunkSig, applyInkOp, inkEditing, repaintInk, inkDropEmptyCmt, markRegions, regionImages, SHP, shpGeo, INK_COLORS, HL_COLORS, sPts, setPts, BOXY, LINEY, lblHtml, hexRgb,
  Ink, INK_CUR, cropInk, isInkDoc, addPage, renderPage, inkDocBar, convertInkDoc, PZ, Scratch
};
};
