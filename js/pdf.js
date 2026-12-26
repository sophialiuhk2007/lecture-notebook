/* PDFs: the reader, your marks and comments on a PDF, the right panel, and questions about what you are reading.
   app.js calls NBPdf(host) once. Everything it uses of the notebook is listed below, by what it is for; it reaches nothing else of app.js,
   and app.js reaches only what is returned at the end:
     Panel       the right panel and the PDF open in it (or in the main area)       Ann        the comments on the open PDF
     Books       the words of a course's readings, for questions                     pageMarks  the quiet "p. 12" beside a block
     pdfjsReady  loads PDF.js, for text and pictures of pages without the reader
   Kept in: courses/<course> { readings }, courses/<course>/ann/<reading> (comments), docs/<note>/chat/<chat> (questions). Highlights and pen
   strokes are saved into a copy of the PDF itself. Styles: css/reader.css. Tests: tests/reader.test.js. */
window.NBPdf = function (H) {
  'use strict';
  const $ = (id) => document.getElementById(id), patchHtml = window.NBRedraw;
  // small helpers
  const { esc, now, uid, plainData, isMac, lsGet, lsSet, cap1, fmtAgo } = H;
  // keeping things: the database, stored files, the "Saved" line
  const { Store, BLOB, setSave } = H;
  // the window: messages, menus, dialogs
  const { toast, openMenu, modal, copyText } = H;
  // the notes beside the PDF: which is open, putting something in, going to a place in them
  const { state, ordered, sortOrder, insertBlocksAfter, storeImage, renderAll, stopEdit, clearSel, selIds, undo, jumpTo, openDoc, isInkDoc, courseNames, renderSide, SideReads, sideReadingMenu, convertReading, makeOutline, makePdf } = H;
  // showing words with math
  const { textHtml, inlineHtml, viewHtml, markMath, normClaude, richSelText } = H;
  // comment threads: a comment on a PDF is drawn and answered like a comment on a note
  const { cmtDrafts, pendingReps, cmtCard, keepFocus, cmtInlineSync, repOf, keepHighlights, fitCmtUI, layoutCmts, paintCmtHl } = H;
  // asking (js/ask.js) and what goes with a question
  const { Ask, getSample, blockPlain, docContextNear, ctxClean, chatBlocks } = H;
  // what else the right panel can show
  const { Ink, INK_CUR, Scratch, SideNote } = H;

// ---------------------------------------------------------------- comments on a PDF reading
// Highlights, pen strokes and text boxes live in the PDF's own copy (see Panel.saveMarks). Comments are kept per reading, for all notes of
// its course: courses/<course>/ann/<reading> { box: […] }. Positions are fractions of the page width (x and y), so they hold at any zoom.
const Ann = {
  rid: null, data: null, saveT: 0,
  ckey() { return (Panel.reader && Panel.reader.ckey) || Panel.slug(Panel.curCourse()); }, // (the reading's own course, while one is open)
  async load(rid) {
    this.rid = rid; this.data = { box: [] }; const ck = this.ckey(); let x = null;
    try { if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + ck + '/ann/' + rid).get(); x = d.exists ? plainData(d) : null; } else x = JSON.parse(lsGet('nb.ann.' + ck + '.' + rid) || 'null'); } catch (e) {}
    if (this.rid !== rid) return; const made = this.data.box; // (a comment made while it loaded)
    this.data = Object.assign({}, x, { box: ((x && x.box) || []).concat(made) }); this.data.box.forEach(b => this.norm(b)); this.renderCmts();
  },
  // saving: what to write (the reading, its comments, its course) is taken when save() is called, so a write still happens when the reading
  // is closed or another one is opened within the half second
  save(rid, D, ck) {
    rid = rid || this.rid; D = D || (rid === this.rid ? this.data : null); if (!rid || !D) return; ck = ck || this.ckey();
    (this._pend || (this._pend = new Map())).set(ck + '|' + rid, { rid, D, ck }); clearTimeout(this.saveT); this.saveT = setTimeout(() => this.flush(), 500);
  },
  flush() {
    clearTimeout(this.saveT); const P = this._pend; if (!P || !P.size) return; const all = [...P.values()]; P.clear();
    for (const { rid, D, ck } of all) { const o = JSON.parse(JSON.stringify(Object.assign({}, D, { updated: now() })));
      if (Store.mode === 'db') Store.write('ann:' + rid, () => Store.db.doc('courses/' + ck + '/ann/' + rid).set(o)); else { lsSet('nb.ann.' + ck + '.' + rid, JSON.stringify(o)); setSave('ok'); } }
  },
  // a comment goes, and its mark with it (unless you had highlighted it before commenting: b.mk). Undo or ⌘Z on the PDF brings both back
  remove(key, quiet) {
    const id = String(key).replace(/^box:/, ''), D = this.data, i = D ? D.box.findIndex(x => x.id === id) : -1; if (i < 0) return; const [b] = D.box.splice(i, 1);
    const g = this.gone(b); if (b.aid && !b.mk) Panel.boxDelete(b); const open = this.isOpen(id); if (!quiet && (b.text || (b.replies || []).length)) toast('Comment deleted', 'Undo', () => { this.restoreGone(g); if (open) this.showPop(id); });
    this.save(); this.closePop(); this.renderCmts();
  },
  // deleted PDF comments, kept aside by their mark's id (the mark itself is kept too, from EmbedPDF's delete event)
  gone(b) { const G = this._gone || (this._gone = new Map()); const g = { rid: this.rid, b: JSON.parse(JSON.stringify(b)), obj: null, t: Date.now() }; G.set(b.aid || b.id, g); if (G.size > 40) G.delete(G.keys().next().value); return g; },
  // Undo: the comment and its mark come back
  restoreGone(g) {
    if (!g || this.rid !== g.rid || !this.data) return; const R = Panel.reader; const G = this._gone; if (G) G.delete(g.b.aid || g.b.id);
    if (!this.data.box.some(x => x.id === g.b.id)) { this.data.box.push(g.b); this.save(); }
    if (g.b.aid && R && R.reg) { let has = false; try { has = !!(Panel.epAnn(R).getState().byUid || {})[g.b.aid]; } catch (e) {} if (!has && g.obj) try { Panel.epAnn(R).createAnnotation(g.obj.pageIndex, g.obj); } catch (e) { console.warn('restore mark', e); } }
    this.renderCmts();
  },
  crop(p, r) { return Panel.epCrop(p, r); },
  // the words inside a box
  async boxText(p, r) {
    const R = Panel.reader; try { const doc = Panel.epDoc(R), pg = doc.pages[p - 1], W = pg.size.width; const rs = await new Promise((res, rej) => R.reg.getEngine().getPageTextRects(doc, pg).wait(res, rej));
      const x0 = r[0] * W, y0 = r[1] * W, x1 = x0 + r[2] * W, y1 = y0 + r[3] * W; let last = null, out = '';
      for (const t of rs) { const o = t.rect.origin, s = t.rect.size, cx = o.x + s.width / 2, cy = o.y + s.height / 2; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; if (last != null && Math.abs(cy - last) > s.height * 0.6) out += '\n'; last = cy; out += t.content; }
      return pdfWords(out); } catch (e) { return ''; }
  },
  // each comment is a thread like a note comment (text, replies, highlights), so the notes' comment card works on it unchanged. Older
  // boxes (q / ans) are turned into threads.
  owner() { const rid = this.rid; return { id: 'pdf:' + rid, pdf: true, get comments() { return (Ann.data && Ann.rid === rid && Ann.data.box) || []; } }; },
  cmtOf(id) { const b = this.data && this.data.box.find(x => x.id === id); return [b ? this.owner() : null, b || null]; },
  norm(b) {
    if (!b) return b; if (!b.created) b.created = b.t || now();
    if (b.ans != null && !b.replies) { if (!b.text) b.text = b.q || ''; b.replies = b.ans && b.ans !== '…' ? [{ id: uid('r'), who: 'claude', text: b.ans, t: b.t || now() }] : []; delete b.ans; }
    return b;
  },
  // resolved comments are hidden unless “Show resolved” is on (or you clicked the resolved comment's mark: its card shows)
  cmtList() { return this.data ? this.data.box.map(b => this.norm(b)).filter(b => !b.resolved || state.showResolved || this.showRes || b.id === this._peek).sort((a, c) => a.p - c.p || a.r[1] - c.r[1] || a.r[0] - c.r[0]) : []; },
  pcCard(b, list) {
    this.norm(b); const o = this.owner(), R = Panel.reader, asked = (b.replies || []).some(r => r.who === 'claude') || !!pendingReps[b.id];
    o.pop = !list && !this.cmtsShown(); o.rest = !list && !o.pop && this.pgAct !== b.id; // (in the margin only the one you work in is open)
    // (beside its passage a card needs neither the page nor the words; in the list it does)
    const head = !list ? '' : '<div class="pch"><button class="lnk" data-pcgo="' + esc(b.id) + '" title="Show it on the page">p. ' + b.p + '</button></div>';
    let h = cmtCard(o, b).replace('<div class="cmt', '<div class="cmt pcmt' + (list ? ' inlist' : '') + (asked ? ' ai-p' : '')).replace(/^(<div class="cmt[^>]*>)/, '$1' + head);
    if (asked && R && R.pdf) h = linkPages(h, (b.replies || []).flatMap(r => r.cites || []), R.pdf.numPages); return h;
  },
  cmtsShown() { const c = Panel.rq('.reader .rcmts'); return !!(c && !c.hidden && c.offsetParent); },
  // drawn again, a conversation stays where you had scrolled it; a new question is brought to the top, with its answer coming under it
  renderCmts() {
    const at = new Map([...document.querySelectorAll('.pcmt>.cthr')].map(t => [t.parentNode.dataset.cid, t.scrollTop])); this.drawCmts();
    document.querySelectorAll('.pcmt>.cthr').forEach(t => { const id = t.parentNode.dataset.cid, L = pendingReps[id]; if (at.has(id)) t.scrollTop = at.get(id); if (L && this._asked !== L.id) { this._asked = L.id; this._fol = { id, at: L.at }; } });
    this.followQ();
  },
  // until you scroll it yourself
  followQ() { const F = this._fol, t = F && document.querySelector('.pcmt[data-cid="' + F.id + '"]>.cthr'); if (!t) return; const q = F.at && t.querySelector('.rep[data-rk="' + F.at + '"]'); t.scrollTop = q ? q.getBoundingClientRect().top - t.getBoundingClientRect().top + t.scrollTop : 0; },
  // the column of comment cards beside the reading (and the card in the popup, if one is open)
  drawCmts() {
    const host = Panel.rq('.reader .rcmts'); const list = this.cmtList();
    if (host && Panel.page) this.renderPg(host, list);
    else if (host) {
      const want = lsGet('nb.pcmtsP') === '1' && list.length > 0; if (host.hidden === want) host.hidden = !want;
      if (want) {
        const ae = document.activeElement; const foc = ae && ae.matches && ae.matches('.pcmt textarea') && host.contains(ae) ? { cid: ae.closest('.cmt').dataset.cid, sel: ae.matches('[data-creply]') ? '[data-creply]' : ae.matches('[data-repedit]') ? '[data-repedit]' : '[data-ctext]', a: ae.selectionStart, b: ae.selectionEnd } : null;
        const st = host.scrollTop;
        host.innerHTML = list.map(b => this.pcCard(b, true)).join('');
        host.scrollTop = st;
        if (foc) { const ta = host.querySelector('.cmt[data-cid="' + foc.cid + '"] textarea' + foc.sel); if (ta) { ta.focus(); try { ta.setSelectionRange(foc.a, foc.b); } catch (e) {} } }
        fitCmtUI(host); paintCmtHl(host);
      }
    }
    const pop = document.querySelector('.annpop.pcpop'); if (pop) { const b = this.data && this.data.box.find(x => x.id === pop.dataset.abox); if (!b) pop.remove(); else { keepFocus(() => { pop.innerHTML = this.pcCard(b); }); fitCmtUI(pop); paintCmtHl(pop); this.place(pop); } }
    this.drawPins();
  },
  toggleResolved(on) { this.showRes = on == null ? !this.showRes : !!on; this._peek = null; this.renderCmts(); return this.showRes; },
  // ---- the margin of a PDF page (like a typed note's): a card for each comment, next to its mark, following it as the PDF scrolls / zooms
  renderPg(host, list) {
    const want = lsGet('nb.pcmts') !== '0'; const rd = host.closest('.reader'); host.hidden = !want; if (rd.classList.contains('nocm') === want) { rd.classList.toggle('nocm', !want); Panel.syncEp(); } // (the paper column moves: the viewer follows it)
    if (!want) return;
    const ae = document.activeElement; const foc = ae && ae.matches && ae.matches('.pcmt textarea') && host.contains(ae) ? { cid: ae.closest('.cmt').dataset.cid, sel: ae.matches('[data-creply]') ? '[data-creply]' : ae.matches('[data-repedit]') ? '[data-repedit]' : '[data-ctext]', a: ae.selectionStart, b: ae.selectionEnd } : null;
    const old = {}; host.querySelectorAll('.pclist .cmt[data-cid]').forEach(c => { old[c.dataset.cid] = c.style.getPropertyValue('--y'); });
    host.innerHTML = '<div class="pclist noanim">' + list.map(b => this.pcCard(b)).join('') + '</div>';
    host.querySelectorAll('.pclist .cmt[data-cid]').forEach(c => { if (old[c.dataset.cid]) c.style.setProperty('--y', old[c.dataset.cid]); });
    if (foc) { const ta = host.querySelector('.cmt[data-cid="' + foc.cid + '"] textarea' + foc.sel); if (ta) { ta.focus({ preventScroll: true }); try { ta.setSelectionRange(foc.a, foc.b); } catch (e) {} } }
    fitCmtUI(host); paintCmtHl(host); this.layoutPg(true);
  },
  // Google-Docs style, as in the notes: each card as close to its mark as it can be, the selected one right next to it, the others make room
  layoutPg(noanim) {
    const R = Panel.reader; const host = Panel.page && Panel.rq('.reader .rcmts'); if (!R || !R.reg || !host || host.hidden || !host.offsetParent || !this.data) return;
    const list = host.querySelector('.pclist'); if (!list) return; const base = list.getBoundingClientRect().top; const cards = [...list.querySelectorAll('.cmt.pcmt')]; if (!cards.length) return;
    const it = cards.map(c => { const b = this.data.box.find(x => x.id === c.dataset.cid); const y = b ? Panel.epScreenY(R, b.p - 1, b.r[1]) : null; c.classList.toggle('sel', c.dataset.cid === this.pgAct); return { c, want: y == null ? 1e6 : y - base - 6, h: c.offsetHeight }; }).sort((a, b) => a.want - b.want);
    const k = it.findIndex(x => x.c.dataset.cid === this.pgAct);
    if (k < 0) { let y = -1e9; it.forEach(x => { x.top = Math.max(x.want, y); y = x.top + x.h + 8; }); }
    else { const room = host.getBoundingClientRect().bottom - base - it[k].h - 8; it[k].top = it[k].want > 0 && it[k].want > room ? Math.max(4, room) : it[k].want; /* (all of the open one is on the screen) */ for (let i = k + 1; i < it.length; i++) it[i].top = Math.max(it[i].want, it[i - 1].top + it[i - 1].h + 8); for (let i = k - 1; i >= 0; i--) it[i].top = Math.min(it[i].want, it[i + 1].top - it[i].h - 8); }
    if (noanim) list.classList.add('noanim');
    it.forEach(x => x.c.style.setProperty('--y', Math.round(x.top) + 'px'));
    if (list.classList.contains('noanim')) requestAnimationFrame(() => requestAnimationFrame(() => list.classList.remove('noanim')));
  },
  // scroll the PDF so a comment's mark is in view (about a third down), when it isn't
  pgShow(b, always) {
    const R = Panel.reader; if (!R || !R.reg || !b) return; const L = $('epLayer').getBoundingClientRect(); const y = Panel.epScreenY(R, b.p - 1, b.r[1]);
    if (!always && y != null && y > L.top + 20 && y < L.bottom - 60) return;
    const sz = Panel.epPageSize(R, b.p - 1); const W = sz ? sz.width : 612;
    try { Panel.epScroll(R).scrollToPage({ pageNumber: b.p, pageCoordinates: { x: b.r[0] * W, y: b.r[1] * W }, alignY: 30, behavior: 'smooth' }); } catch (e) { Panel.goPage(b.p); }
  },
  toggleCmts(on) { lsSet(Panel.page ? 'nb.pcmts' : 'nb.pcmtsP', on ? '1' : '0'); if (on && !this.cmtList().length) toast('No comments on this reading yet'); this.closePop(); this.renderCmts(); },
  // a card was clicked: go to its mark on the page
  goMark(id) { const b = this.data && this.data.box.find(x => x.id === id); const R = Panel.reader; if (!b || !R) return; if (Panel.page) { this.showPop(id); return; } Panel.goPage(b.p);
    document.querySelectorAll('.pcmt[data-cid="' + id + '"]').forEach(c => { c.classList.add('hot'); setTimeout(() => c.classList.remove('hot'), 1200); });
    if (b.aid && R.reg) setTimeout(() => { try { R._boxSel = b.aid; Panel.epAnn(R).selectAnnotation(b.p - 1, b.aid); } catch (e) {} }, 350); },
  // the reading's text around page p, for Claude (up to cap characters: the pages nearest it)
  async docText(R, p, cap) {
    cap = cap || 40000; if (!R.pdf || Panel.reader !== R) return { text: '', n: 0 }; const N = R.pdf.numPages, pages = new Array(N).fill(''), c = Math.max(0, Math.min(N - 1, (p || 1) - 1)); let got = 0;
    for (let d = 0; d < N && got < cap; d++) for (const i of d ? [c + d, c - d] : [c]) if (i >= 0 && i < N) { pages[i] = (await Panel.pageText(i)).raw.replace(/\n{3,}/g, '\n\n').trim(); got += pages[i].length + 16; }
    const n = pages.length; const cost = i => pages[i].length + 16; let total = 0; for (let i = 0; i < n; i++) total += cost(i);
    let keep = new Set(pages.map((_, i) => i));
    if (total > cap) { keep = new Set(); let used = 0; const c0 = Math.max(0, Math.min(n - 1, (p || 1) - 1));
      for (let d = 0; d < n; d++) for (const i of d ? [c0 + d, c0 - d] : [c0]) { if (i < 0 || i >= n || keep.has(i)) continue; if (used + cost(i) > cap && keep.size) continue; keep.add(i); used += cost(i); } }
    let out = '', skip = 0, left = cap;
    for (let i = 0; i < n; i++) { if (!keep.has(i)) { skip++; continue; } if (skip) { out += '[… ' + skip + ' page' + (skip > 1 ? 's' : '') + ' left out …]\n'; skip = 0; }
      const t = pages[i].slice(0, Math.max(0, left - 16)); out += '--- page ' + (i + 1) + ' ---\n' + (t || '(no text on this page)') + '\n'; left -= t.length + 16; }
    if (skip) out += '[… ' + skip + ' page' + (skip > 1 ? 's' : '') + ' left out …]\n';
    return { text: out, n, partial: total > cap };
  },
  // asking in a comment's thread (js/ask.js writes the answer). The thread is saved into this reading's comments even if you close it meanwhile
  thread(b) {
    const D = this.data, rid = this.rid, ck = this.ckey(), id = b.id, R = Panel.reader; const cur = () => (this.rid === rid && this.data && this.data.box.find(x => x.id === id)) || null;
    return { cid: id, get: cur,
      edit: fn => { const x = cur(); if (!x) return false; this.norm(x); fn(x); x.kind = 'ask'; this.save(); Panel.boxLabel(x); return true; },
      finish: async fn => { const x = cur(), o = x || D.box.find(y => y.id === id); if (!o) return false; fn(o); for (const r of o.replies || []) if (/\[\[/.test(r.text || '')) { const c = takeCites(r.text); r.text = c.text.replace(/\s*\[\[\s*p[^\]]*$/i, '').trim(); if (c.cites.length) r.cites = c.cites; }
        if (x && !this.isOpen(id)) this.unread.add(id); if (x) this.save(); else this.save(rid, D, ck); return true; },
      paint: () => this.renderCmts(), // (an answer that arrives after you moved on doesn't open over what you do now: its pin says so)
      layout: () => { this.followQ(); if (Panel.page) this.layoutPg(true); else this.follow(); },
      context: (turn, say) => this.askContext(R, b, say) };
  },
  // what goes with the question: the part they boxed / selected (its text and a picture of it), its page, and the whole reading
  async askContext(R, b, say) {
    if (!R) throw { webMsg: 'Open the reading again to ask about it.' }; const course = R.course != null ? R.course : Panel.curCourse();
    say('Reading the document…');
    const [blob, inside, page, whole] = await Promise.all([this.crop(b.p, b.whole ? this.pageBox(R, b.p) : b.r).catch(() => null), b.sel || b.whole ? '' : this.boxText(b.p, b.r), Panel.pageText(b.p - 1).then(t => t.raw, () => ''), this.docText(R, b.p).catch(() => ({ text: '' }))]);
    const text = 'They are reading "' + R.title + '"' + (whole.n ? ' (' + whole.n + ' pages)' : '') + ' for ' + (course || 'a course') + ', and ' + (b.whole ? 'ask about page ' + b.p : b.sel ? 'selected a passage on page ' + b.p : 'boxed a part of page ' + b.p) + (blob ? '; the picture attached shows that part' : '') + '. Here "their notes" means this reading: answer about that part, in its notation, and give the page when you point elsewhere.' +
      (b.sel && b.quote ? '\n\nThe selected text:\n' + b.quote.slice(0, 4000) : '') +
      (inside ? '\n\nThe text inside the box (formulas drawn as images are missing from it; read them from the picture):\n' + inside.slice(0, 3000) : '') +
      (page ? '\n\nThe text of page ' + b.p + ':\n' + page.slice(0, 8000) : '') +
      (whole.text ? '\n\nThe whole document' + (whole.partial ? ' (too long to include fully: the pages nearest page ' + b.p + ')' : '') + ':\n<document>\n' + whole.text + '</document>' : '') + CITE_RULE(R.title);
    return { text, images: blob ? [blob] : [] };
  },
  // ---- the comment card for one mark: in the column beside the reading when it's open, otherwise in a popup next to the mark
  closePop() { document.querySelectorAll('.annpop').forEach(x => x.remove()); },
  // what you began and left empty goes, with its mark
  dismissPop() {
    this.closePop(); this.pgAct = null; if (this.data && this.data.box.some(b => Ask.keeping(b.id))) Ask.keepOff(); if (this.data && this.data.box.some(b => b.id === state.editingCmt)) state.editingCmt = null; if (!this.data) return;
    for (const b of this.data.box.filter(b => b.kind === 'new' && !b.text && !(b.replies || []).length && !pendingReps[b.id] && !(cmtDrafts['e:' + b.id] || '').trim() && !(cmtDrafts[b.id] || '').trim())) { if (state.editingCmt === b.id) state.editingCmt = null; this.remove('box:' + b.id, true); }
  },
  // the open comment is put away, and its mark is no longer selected, so that the next press on it opens it again
  shut() { this.dismissPop(); const R = Panel.reader; if (R && R.reg) try { Panel.epAnn(R).deselectAnnotation(); } catch (e) {} if (R) R._boxSel = null; this.renderCmts(); },
  unread: new Set(),
  isOpen(id) { return !!document.querySelector('.annpop.pcpop[data-abox="' + id + '"]') || (this.cmtsShown() && this.pgAct === id); },
  // a small mark at the page's edge for each comment, while the comments themselves aren't beside the page
  drawPins() {
    const L = $('epLayer'), R = Panel.reader; if (!L) return; const old = new Map([...L.querySelectorAll('.epin')].map(x => [x.dataset.pin, x]));
    if (R && R.reg && this.data && !this.cmtsShown()) { const b0 = L.getBoundingClientRect(); let last = -99;
      for (const b of this.cmtList()) { if (b.kind === 'new' && (!(cmtDrafts[b.id] || '').trim() || this.isOpen(b.id))) continue; const W = (Panel.epPageSize(R, b.p - 1) || { width: 612 }).width, u = Panel.epScreenRect(R, b.p - 1, { origin: { x: 0, y: b.r[1] * W }, size: { width: W, height: 8 } }); if (!u || u.top < b0.top - 20 || u.top > b0.bottom) continue;
        const y = Math.max(last + 20, u.top - b0.top - 4); last = y; let p = old.get(b.id); if (p) old.delete(b.id); else { p = document.createElement('button'); p.dataset.pin = b.id; p.innerHTML = Panel.IC.cmt; p.title = 'Open the comment'; p.setAttribute('aria-label', 'Open the comment'); L.append(p); }
        p.className = 'epin' + (pendingReps[b.id] ? ' busy' : '') + (this.unread.has(b.id) ? ' unread' : '') + (this.isOpen(b.id) ? ' on' : ''); p.style.top = y + 'px'; p.style.left = Math.max(2, Math.min(b0.width - 24, u.right - b0.left - 22)) + 'px'; } }
    old.forEach(x => x.remove());
  },
  pageBox(R, p) { const s = Panel.epPageSize(R, p - 1) || { width: 612, height: 792 }; return [0, 0, 1, s.height / s.width]; },
  // a question or a note on the page: a comment there, whose conversation knows its passage and nothing of the other comments
  ask(R, o) {
    if (!this.data) return; this.dismissPop(); const W = p => (Panel.epPageSize(R, p - 1) || { width: 612 }).width, fr = (r, w) => [r.origin.x / w, r.origin.y / w, r.size.width / w, r.size.height / w].map(v => +v.toFixed(5));
    const b = { id: uid('b'), kind: 'new', t: now(), created: now() };
    if (o.sel) { const ids = Panel.highlightSel(R, o.sel), f = o.sel.f[0]; if (!ids.length) return; Object.assign(b, { p: f.pageIndex + 1, r: fr(f.rect, W(f.pageIndex + 1)), sel: true, quote: o.sel.t.slice(0, 4000), aid: ids[0].id }); if (ids.length > 1) b.also = ids.slice(1); }
    else if (o.mark) { const m = o.mark; Object.assign(b, { p: m.pageIndex + 1, r: fr(m.rect, W(m.pageIndex + 1)), sel: true, mk: 1, quote: pdfWords(m.custom && m.custom.text).slice(0, 4000), aid: m.id }); }
    else if (o.area) { const a = o.area, aid = crypto.randomUUID(); Object.assign(b, { p: a.p, r: a.r, aid }); try { Panel.epAnn(R).createAnnotation(a.i, { type: R.EP.PdfAnnotationSubtype.SQUARE, id: aid, pageIndex: a.i, rect: a.rc, strokeColor: '#2f8f96', color: 'transparent', opacity: 1, strokeWidth: 1.5, contents: '', flags: ['print'], created: new Date() }); } catch (e) { console.warn('box', e); } }
    else { const p = R.page || 1, L = $('epLayer').getBoundingClientRect(), u = Panel.epScreenRect(R, p - 1, { origin: { x: 0, y: 0 }, size: { width: W(p), height: 1 } }), y = u ? Math.max(0, (L.top + 30 - u.top) / u.width) : 0; Object.assign(b, { p, r: [0.25, +y.toFixed(5), 0.5, 0.01], whole: 1 }); }
    if (o.text) cmtDrafts[b.id] = o.text; this.data.box.push(b); this.save(); this.showPop(b.id); if (o.mode) Ask.askIn(this.thread(b), '', o.mode);
  },
  showPop(id, edit) {
    this.closePop(); const b = this.data && this.data.box.find(x => x.id === id); const R = Panel.reader; if (!b || !R) return; this.norm(b); this._peek = b.resolved ? b.id : null;
    this.unread.delete(id); if (this.cmtsShown() && Panel.page) this.pgAct = id;
    const e = cmtDrafts['e:' + id]; if (e != null) { if (e.trim()) state.editingCmt = id; else delete cmtDrafts['e:' + id]; } // (a question you were changing when you closed it)
    if (edit === 'ask' || edit === 'note') { state.editingCmt = b.id; state.editingRep = null; }
    this.renderCmts();
    let card;
    if (this.cmtsShown() && Panel.page) { this.pgShow(b); card = Panel.rq('.rcmts .pcmt[data-cid="' + id + '"]');
      const t1 = card && card.querySelector('textarea[data-ctext],textarea[data-creply]'); if (t1) { t1.focus({ preventScroll: true }); t1.setSelectionRange(t1.value.length, t1.value.length); } return; }
    if (this.cmtsShown()) { card = Panel.rq('.rcmts .pcmt[data-cid="' + id + '"]'); if (card) { card.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); card.classList.add('hot'); setTimeout(() => card.classList.remove('hot'), 1200); } }
    else { const pop = document.createElement('div'); pop.className = 'annpop pcpop'; pop.dataset.abox = id; pop.innerHTML = this.pcCard(b); document.body.appendChild(pop); fitCmtUI(pop); paintCmtHl(pop); this.place(pop); card = pop.querySelector('.pcmt'); }
    const t0 = card && card.querySelector('textarea[data-ctext],textarea[data-creply]'); if (t0) { t0.focus(); t0.setSelectionRange(t0.value.length, t0.value.length); }
  },
  // the buttons of a PDF comment card (the same ones as on a note's comment)
  cardAction(k, card, act) {
    const id = card.dataset.cid; const b = this.data && this.data.box.find(x => x.id === id); if (!b) return; const o = this.owner();
    if (Ask.act(k, this.thread(b), act, card)) return;
    if (k === 'shut') { this.shut(); return; }
    const after = () => { this.save(); Panel.boxLabel(b); this.renderCmts(); };
    if (k === 'keephl') { keepHighlights(o, b); return; }
    if (k === 'del') { if (state.editingCmt === id) state.editingCmt = null; this.remove('box:' + id); return; }
    if (k === 'tonotes') { Ask.keepOff(); const R = Panel.reader; const ans = (b.replies || []).filter(r => r.who === 'claude').pop(), body = ans ? ans.text : [b.text].concat((b.replies || []).map(r => r.text)).filter(Boolean).join('\n\n'); Panel.toNotes(R, 'box', { kind: 'read', title: plainSrc(Panel.src(R, b.p)), text: body }, b.p); return; }
    if (k === 'edit') { state.editingCmt = id; state.editingRep = null; delete cmtDrafts['e:' + id]; this.renderCmts(); const ta = card.isConnected ? card.querySelector('textarea[data-ctext]') : document.querySelector('.pcmt[data-cid="' + id + '"] textarea[data-ctext]'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } return; }
    if (k === 'redit' || k === 'rsave' || k === 'rcancel' || k === 'rdel') {
      const rk = act.dataset.rk; const r = repOf(b, rk); if (!r) return;
      if (k === 'redit') { state.editingRep = { cid: id, rk }; state.editingCmt = null; }
      if (k === 'rsave') { const ta = card.querySelector('.rep[data-rk="' + rk + '"] textarea[data-repedit]'); const was = r.text, v = ta ? markMath(ta.value.trim(), r.text) : r.text;
        if (v) { if (v !== r.text) { r.text = v; r.edited = now(); } } else b.replies = b.replies.filter(x => x !== r); state.editingRep = null; delete cmtDrafts['r:' + id + ':' + rk]; if (v && v !== was && r.ask) { this.save(); Ask.again(this.thread(b), rk); return; } }
      if (k === 'rcancel') { state.editingRep = null; delete cmtDrafts['r:' + id + ':' + rk]; }
      if (k === 'rdel') { b.replies = b.replies.filter(x => x !== r); if (state.editingRep && state.editingRep.cid === id) state.editingRep = null; }
      after(); if (k === 'redit') { const ta = document.querySelector('.pcmt[data-cid="' + id + '"] textarea[data-repedit]'); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); } } return;
    }
    if (k === 'save' || k === 'saveask') { const ta = card.querySelector('textarea[data-ctext]'); const v = ta ? markMath(ta.value.trim(), b.text) : ''; delete cmtDrafts['e:' + id]; state.editingCmt = null;
      if (!v && k === 'save' && !(b.replies || []).length) { this.remove('box:' + id); this.renderCmts(); return; }
      const was = b.text; b.text = v || was; if (b.kind === 'new') b.kind = 'note'; after(); // (a question that was changed is asked again, and its answer replaced)
      if (Ask.isThread(b) && b.text !== was) Ask.again(this.thread(b), ''); return; }
    if (k === 'cancel') { delete cmtDrafts['e:' + id]; state.editingCmt = null; if (b.kind === 'new' && !b.text) { this.remove('box:' + id); this.renderCmts(); return; } this.renderCmts(); return; }
    if (k === 'resolve') { b.resolved = !b.resolved; if (b.resolved) { this._peek = null; this.closePop(); if (this.pgAct === id) this.pgAct = null; toast('Resolved', 'Undo', () => { b.resolved = false; after(); }); } after(); return; }
    if (k === 'reply') { const inp = card.querySelector('[data-creply]'); const v = inp ? markMath(inp.value.trim()) : '';
      if (!v) { if (inp) inp.focus(); return; } delete cmtDrafts[id]; if (inp) inp.value = '';
      if (b.kind === 'new') { b.text = v; b.kind = 'note'; after(); return; }
      b.replies = (b.replies || []).concat([{ id: uid('r'), who: 'me', text: v, t: now() }]); after(); return; }
  },
  // ---- pointer on a page: pen strokes, boxes, erasing
  // the card sits under its passage, or over it when there is more room there, so the words it is about stay in sight. It follows them as the
  // page scrolls and waits at the edge once they are gone
  place(pop) {
    const L = $('epLayer'), lb = L && !L.hidden ? L.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight }, R = Panel.reader;
    const b = this.data && this.data.box.find(x => x.id === pop.dataset.abox), W = b && R ? (Panel.epPageSize(R, b.p - 1) || { width: 612 }).width : 0;
    const u = (W && Panel.epScreenRect(R, b.p - 1, { origin: { x: b.r[0] * W, y: b.r[1] * W }, size: { width: b.r[2] * W, height: b.r[3] * W } })) || { left: lb.right - 60, right: lb.right - 40, top: lb.top + 30, bottom: lb.top + 40 };
    pop.style.visibility = u.bottom < lb.top || u.top > lb.bottom ? 'hidden' : ''; // (it waits, unseen, while its passage is scrolled away)
    if (!Panel.page && lb.left > pop.offsetWidth + 24) { // beside the page, level with its passage: none of the page is covered
      pop.style.setProperty('--room', Math.min(300, innerHeight - 200) + 'px'); pop.style.left = lb.left - pop.offsetWidth - 8 + 'px'; pop.style.top = Math.max(50, Math.min(innerHeight - pop.offsetHeight - 8, Math.max(lb.top, Math.min(lb.bottom - 40, u.top - 6)))) + 'px'; return; }
    const over = u.top - lb.top - 16, under = lb.bottom - u.bottom - 16; if (pop._up === undefined) pop._up = under < 300 && over > under;
    pop.style.setProperty('--room', Math.max(110, Math.min(360, (pop._up ? over : under) - 150)) + 'px');
    const w = pop.offsetWidth, h = pop.offsetHeight, top = pop._up ? u.top - h - 8 : u.bottom + 8;
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, Math.max(lb.left + 8, Math.min(lb.right - w - 8, (u.left + u.right - w) / 2)))) + 'px';
    pop.style.top = Math.max(8, Math.max(lb.top + 8, Math.min(lb.bottom - h - 8, top))) + 'px';
  },
  follow() { const L = $('epLayer'); if (!L || L.hidden || !Panel.reader) { this.closePop(); return; } const p = document.querySelector('.annpop.pcpop'); if (p) this.place(p); },
  // the box a chat message came from: scroll to it and open it
  goBox(id) { const b = this.data && this.data.box.find(x => x.id === id); if (!b) return; Panel.goPage(b.p, true); setTimeout(() => this.showPop(id), 450); },
  // ---- full screen: the reading fills the window, Claude chat on the right
};
document.addEventListener('click', e => {
  const gb = e.target.closest && e.target.closest('[data-gobox]'); if (gb) { Ann.goBox(gb.dataset.gobox); return; }
  // (writing in the notes leaves the open comment where it is, to read from; one you left empty goes)
  if (!e.target.closest('.annpop,.selbub,.pcmt,.menu,.toast,.modal,#epLayer,.rdbar') && (document.querySelector('.annpop') || Ann.pgAct) && !(e.target.closest('#scroll,#fmt') && !e.target.closest('.cmt,mark,[data-cid],[data-cmt]') && !Panel.page && !document.querySelector('.pcmt.fresh'))) Ann.shut();
  const pin = e.target.closest('.epin'); if (pin && !(e.detail > 1)) { const id = pin.dataset.pin, on = Ann.isOpen(id); Ann.dismissPop(); if (!on) Ann.showPop(id); }
}, true);
for (const k of ['wheel', 'touchmove', 'pointerdown']) document.addEventListener(k, e => { if (e.target.closest && e.target.closest('.pcmt>.cthr')) Ann._fol = null; }, { capture: true, passive: true });
// a press on the page closes the open comment (one on a mark opens that mark's)
document.addEventListener('pointerdown', e => { if (!e.target.closest || !e.target.closest('#epLayer') || e.target.closest('.epin') || !Ann.data) return; Ann._down = [e.clientX, e.clientY]; if (Ann.pgAct || document.querySelector('.annpop')) Ann.shut(); }, true);
// a press inside a part of a page you had boxed opens its comment
document.addEventListener('pointerup', e => { const R = Panel.reader, d = Ann._down; Ann._down = null; if (!d || !R || !R.reg || !Ann.data || Panel.toolId(R) || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 4) return;
  const hit = Ann.cmtList().filter(b => !b.sel && !b.whole && b.aid).map(b => { const W = (Panel.epPageSize(R, b.p - 1) || { width: 612 }).width, u = Panel.epScreenRect(R, b.p - 1, { origin: { x: b.r[0] * W, y: b.r[1] * W }, size: { width: b.r[2] * W, height: b.r[3] * W } }); return u && e.clientX > u.left && e.clientX < u.right && e.clientY > u.top && e.clientY < u.bottom ? [b, u.width * u.height] : null; }).filter(Boolean).sort((a, b) => a[1] - b[1])[0];
  if (hit) setTimeout(() => { if (!R._boxSel && !PdfBub.kind && !document.querySelector('.annpop') && !Ann.pgAct) Ann.showPop(hit[0].id); }, 120); }, true);
// Esc, one step at a time: the comment, the bar over a selection, the tool in use
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !Panel.reader || document.querySelector('.menu,.modal')) return; const R = Panel.reader;
  const f = document.activeElement, card = f && f.closest && f.closest('.pcmt');
  if ((document.querySelector('.annpop') || Ann.pgAct) && (card || !f || f === document.body || Panel._inPdf)) { if (card && f.matches('[data-repedit]')) { state.editingRep = null; Ann.renderCmts(); } else if (card && f.matches('[data-ctext]')) { delete cmtDrafts['e:' + state.editingCmt]; state.editingCmt = null; Ann.renderCmts(); } else Ann.shut(); }
  else if (PdfBub.kind) { PdfBub.hide(); Panel.clearSelText(R); if (R.reg) try { Panel.epAnn(R).deselectAnnotation(); } catch (x) {} R._boxSel = null; } else if (Panel.toolId(R) && !Panel.epTyping(R) && (Panel._inPdf || Panel.page)) Panel.epTool(null); else return;
  e.preventDefault(); e.stopPropagation();
}, true);
// Where you're working: your last press was on the PDF (its viewer or its bars) or somewhere else (the notes, Ask …)
addEventListener('pointerdown', e => { const p = e.composedPath ? e.composedPath() : []; Panel._inPdf = p.some(n => n && n.nodeType === 1 && (n.id === 'epLayer' || n.tagName === 'EMBEDPDF-CONTAINER' || (n.classList && (n.classList.contains('rdbar') || n.classList.contains('pdfbub'))))); }, true);
// EmbedPDF's keyboard shortcuts listen on the whole page once a PDF is open: ⌘C copies the PDF's selection, ⌘Z / ⌘Y, ⌘F, ⌘= ⌘− ⌘0 ⌘1,
// h, p, arrows … (Nov 13: ⌘C in the notes copied an old PDF selection, arrows turned PDF pages). They now get a key only when it's meant
// for the PDF: typing in the viewer (a text box), or the pointer over it / your last click on it with no text selected elsewhere. Only
// EmbedPDF's own listeners are held back — the notebook's undo / copy / find work as usual everywhere else.
const epKeyForPdf = e => {
  const path = e.composedPath ? e.composedPath() : []; if (path.some(n => n && n.tagName === 'EMBEDPDF-CONTAINER')) return true;
  const t = e.target; if (t && t.closest && t.closest('textarea,input,select,[contenteditable],math-field')) return false;
  if (!Panel.reader || !(Panel._inPdf || ((e.metaKey || e.ctrlKey) && Panel._overReader))) return false; // (arrows, h, p: only after a click on the PDF)
  const s = getSelection(); if (s && !s.isCollapsed && String(s).trim()) return false; // (text selected in the notes: ⌘C copies that)
  return true;
};
(() => {
  const D = document, add = D.addEventListener, rem = D.removeEventListener, W = new WeakMap();
  const fromEP = fn => { try { if (/getCommandByShortcut/.test(Function.prototype.toString.call(fn))) return true; } catch (e) {} return /\/ep\/[^\s()]*\.js/.test(new Error().stack || ''); };
  D.addEventListener = function (type, fn, o) { if (type === 'keydown' && typeof fn === 'function' && fromEP(fn)) { const f0 = fn; let w = W.get(f0); if (!w) { w = function (e) { if (epKeyForPdf(e)) return f0.call(this, e); }; W.set(f0, w); } fn = w; } return add.call(this, type, fn, o); };
  D.removeEventListener = function (type, fn, o) { return rem.call(this, type, (type === 'keydown' && typeof fn === 'function' && W.get(fn)) || fn, o); };
})();
// leaving the page or hiding the tab saves the PDF's marks and comments now (not after the usual short wait)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') Panel.saveNow(); });
addEventListener('pagehide', () => Panel.saveNow()); addEventListener('beforeunload', () => Panel.saveNow());
// light / dark: the viewer follows the notebook's theme
new MutationObserver(() => Panel.epTheme()).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => Panel.epTheme()); } catch (e) {}
// with the pointer over the PDF (keyboard focus elsewhere): ⌘Z / ⌘⇧Z undo / redo your marks, ⌘F searches the PDF; Backspace never reaches the notes
window.addEventListener('keydown', e => {
  const R = Panel.reader; if (!R || !R.reg || Panel.page || $('rpanel').hidden || !Panel._overReader) return;
  const t = e.target; if (t && t.closest && (t.closest('embedpdf-container') || t.closest('textarea,input,select,[contenteditable],math-field'))) return;
  const mod = e.metaKey || e.ctrlKey, k = (e.key || '').toLowerCase();
  if (mod && !e.altKey && (k === 'z' || k === 'y')) { e.preventDefault(); e.stopPropagation(); Panel.hist(k === 'y' || e.shiftKey ? 'redo' : 'undo'); return; }
  if (mod && k === 'f') { e.preventDefault(); e.stopPropagation(); Panel.openFind(); return; }
  if ((e.key === 'Backspace' || e.key === 'Delete') && Panel._inPdf) { e.stopPropagation(); }
}, true);
// the PDF comment cards (in the column beside the reading, or the popup): their buttons, and a click on a card shows its mark
document.addEventListener('click', e => {
  const card = e.target.closest && e.target.closest('.cmt.pcmt'); if (!card || !Ann.data) return;
  const go = e.target.closest('[data-pcgo]'); if (go) { Ann.goMark(go.dataset.pcgo); return; }
  const act = e.target.closest('[data-c]'), S0 = getSelection(); if (act && act.matches('.ced2') && S0 && !S0.isCollapsed) return; if (act) { Ann.cardAction(act.dataset.c, card, act); return; }
  const sl = getSelection(); if (!e.target.closest('button,input,textarea,label,a,select') && (!sl || sl.isCollapsed) && card.closest('.rcmts') && (!Panel.page || card.classList.contains('rest'))) Ann.goMark(card.dataset.cid);
});
Object.defineProperty(window.__nb, 'Ann', { get: () => Ann }); Object.defineProperty(window.__nb, 'Ask', { get: () => Ask });

// ---------------------------------------------------------------- right panel: readings + chat
// PDF.js reads the text of readings that aren't open and turns PDFs into pictures; it's fetched the first time it's needed
let pdfjsP = null;
function pdfjsReady() { return pdfjsP || (pdfjsP = import(new URL('pdfjs/pdf.min.mjs', document.baseURI).href).then(m => { const l = window.pdfjsLib || m; l.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.mjs', document.baseURI).href; window.pdfjsLib = l; }).catch(e => { pdfjsP = null; throw e; })); }
// EmbedPDF (the PDF reader): what's switched off, and the page's light / dark look
const EP_OFF = ['mode-view', 'mode-shapes', 'mode-redact', 'mode-insert', 'mode-form', 'annotation-shape', 'redaction', 'insert', 'form', 'annotation-comment', 'annotation-comment-tool', 'panel-comment',
  'annotation-link', 'annotation-widget-edit', 'annotation-style', 'stamp', 'annotation-redaction', 'annotation-delete', 'document', 'page-settings', 'capture'];
const isDarkUI = () => { const t = document.documentElement.dataset.theme; return t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); };
// Two changes to how marks behave (user, Nov 10):
//  • drag a mark in one go: press on any mark and move. EmbedPDF on its own only drags a mark that's already selected, and a press
//    on a selected text box starts editing its text instead. The press still selects the mark; once the pointer moves we move the
//    mark ourselves. A text box you're typing in keeps the normal text behaviour, and the resize / rotate handles keep theirs.
//  • Backspace or Delete removes the selected mark(s) (not while you're typing in a text box).
//  • after you place a text box the Text tool switches off, so a click elsewhere just deselects.
function improveMarks(host, reg) {
  const root = host.shadowRoot; if (!root) return;
  const dm = () => reg.getPlugin('document-manager').provides();
  const ann = () => reg.getPlugin('annotation').provides().forDocument(dm().getActiveDocumentId());
  const zoom = () => { try { return reg.getPlugin('zoom').provides().forDocument(dm().getActiveDocumentId()).getState().currentZoomLevel || 1; } catch (e) { return 1; } };
  const editable = (n) => !!(n && n.nodeType === 1 && (n.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(n.tagName)));
  const typingIn = (n) => { const a = root.activeElement; return editable(a) && (!n || a.contains(n)); };
  // after placing a text box you're back to the pointer, so the next click selects or deselects instead of making another box
  try { const A = reg.getPlugin('annotation').provides(); const t = A.getTool('freeText'); if (t) A.addTool({ ...t, behavior: { ...(t.behavior || {}), deactivateToolAfterCreate: true } }); } catch (e) {}
  let press = null;
  root.addEventListener('pointerdown', e => {
    if (!e.isTrusted) return; // (our own, below)
    if (e.button !== 0) { press = null; return; }
    const t = e.composedPath()[0]; const cur = t && t.nodeType === 1 ? getComputedStyle(t).cursor : '';
    if (/resize|grab/.test(cur) || (t.closest && t.closest('button,[role="button"],[role="menu"]')) || typingIn(t)) { press = null; return; } // handles, toolbars, text being typed
    let before = []; try { before = ann().getSelectedAnnotationIds() || []; } catch (x) {}
    press = { x: e.clientX, y: e.clientY, id: e.pointerId, t, drag: null, before };
  }, true);
  root.addEventListener('pointermove', e => {
    const p = press; if (!p || e.pointerId !== p.id) return;
    if (!(e.buttons & 1)) { press = null; return; }
    if (!p.drag) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 4) return;
      let sel = []; try { sel = ann().getSelectedAnnotations() || []; } catch (x) {}
      // a press on a highlight / underline (or inside a ▭ box) that moves selects text, as on a page without marks (Nov 13: text that
      // was already highlighted couldn't be selected — the press grabbed the highlight)
      const o1 = sel.length === 1 ? sel[0].object : null;
      if (o1 && ((o1.type >= 9 && o1.type <= 12) || o1.type === 5) && !typingIn(p.t)) { press = null; textFrom(p, e); return; }
      if (sel.length !== 1 || typingIn(p.t) || p.before.includes(sel[0].object.id)) { press = null; return; } // nothing / several under the press, or it was already selected (the viewer drags those itself)
      const o = sel[0].object; let can = true; try { const A = reg.getPlugin('annotation').provides(); const tl = A.findToolForAnnotation(o); const v = tl && tl.interaction && tl.interaction.isDraggable; can = typeof v === 'function' ? !!v(o) : v !== false; } catch (x) {}
      if (!can) { press = null; return; } // highlights and underlines stay on their text
      p.drag = { page: o.pageIndex, aid: o.id, lx: p.x, ly: p.y, z: zoom(), raf: 0, dx: 0, dy: 0 };
      try { (root.getSelection ? root.getSelection() : getSelection()).removeAllRanges(); } catch (x) {}
    }
    e.preventDefault(); e.stopPropagation();
    const d = p.drag; d.dx += (e.clientX - d.lx) / d.z; d.dy += (e.clientY - d.ly) / d.z; d.lx = e.clientX; d.ly = e.clientY;
    if (!d.raf) d.raf = requestAnimationFrame(() => { d.raf = 0; const dx = d.dx, dy = d.dy; d.dx = d.dy = 0; if (dx || dy) try { ann().moveAnnotation(d.page, d.aid, { x: dx, y: dy }); } catch (x) {} });
  }, true);
  // the mark lets go and the page's own text selection starts where you pressed (a press handed to the page, which then follows the pointer)
  const textFrom = (p, e) => {
    try { ann().deselectAnnotation(); } catch (x) {}
    const pg = root.elementsFromPoint(p.x, p.y).find(n => n.style && n.style.touchAction === 'none' && n.style.position === 'relative'); if (!pg) return;
    const o = { pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: true, bubbles: true, cancelable: true, composed: true };
    try { pg.dispatchEvent(new PointerEvent('pointerdown', Object.assign({ button: 0, buttons: 1, clientX: p.x, clientY: p.y }, o)));
      pg.dispatchEvent(new PointerEvent('pointermove', Object.assign({ button: -1, buttons: 1, clientX: e.clientX, clientY: e.clientY }, o))); } catch (x) {}
  };
  const end = e => { if (press && e.pointerId === press.id) { if (press.drag) { e.preventDefault(); e.stopPropagation(); const d = press.drag; if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; } if (d.dx || d.dy) try { ann().moveAnnotation(d.page, d.aid, { x: d.dx, y: d.dy }); } catch (x) {} } press = null; } };
  root.addEventListener('pointerup', end, true); root.addEventListener('pointercancel', end, true);
  // A text selection dragged from one page onto the next never ended (Nov 12, user: "highlighting across pages is broken"): EmbedPDF
  // keeps the "dragging" flag per page, so letting go on another page (or off the pages) never finishes the selection, and the
  // Highlight / Underline tool never made its marks. When the pointer is let go and the selection is still "being dragged", finish it
  // ourselves: the tool then makes one mark on each page of the selection.
  const finishSel = () => setTimeout(() => {
    if (!host.isConnected) return;
    try { const SP = reg.getPlugin('selection'); const id = dm().getActiveDocumentId(); if (!SP || !SP.selecting || !SP.selecting.get(id) || typeof SP.endSelection !== 'function') return;
      let mode; try { mode = reg.getPlugin('interaction-manager').provides().forDocument(id).getActiveMode(); } catch (x) {}
      SP.endSelection(id, mode); } catch (x) {}
  }, 0);
  addEventListener('pointerup', finishSel, true); addEventListener('pointercancel', finishSel, true);
  // a press outside the PDF (the notes, Ask …) lets go of the PDF's selected mark, so Delete there never removes it
  const outside = e => { if (!host.isConnected || Panel._inPdf) return; let n = 0; try { n = (ann().getSelectedAnnotationIds() || []).length; } catch (x) {} if (n) try { ann().deselectAnnotation(); } catch (x) {} };
  addEventListener('pointerdown', outside, true);
  // a text box you left untouched ("Insert text") or emptied is removed when you click away from it
  let ftSel = new Set();
  const ftTidy = id => { try { const a = ann(); const S = a.getState(); const t = S.byUid && S.byUid[id]; const o = t && t.object; if (!o || o.type !== 3) return; if ((a.getSelectedAnnotationIds() || []).includes(id)) return;
    const c = String(o.contents || '').trim(); if (!c || /^insert text( here)?$/i.test(c)) a.deleteAnnotation(o.pageIndex, o.id); } catch (x) {} };
  let offFt = null; try { offFt = reg.getPlugin('annotation').provides().onStateChange(() => { let cur = []; try { cur = ann().getSelectedAnnotations() || []; } catch (x) {}
    const now = new Set(cur.filter(s => s.object.type === 3).map(s => s.object.id)); for (const id of ftSel) if (!now.has(id)) setTimeout(() => ftTidy(id), 300); ftSel = now; }); } catch (x) {}
  // Backspace / Delete (only when you're working in the PDF: your last click was on it)
  window.addEventListener('keydown', e => {
    if (!host.isConnected || (e.key !== 'Backspace' && e.key !== 'Delete') || !Panel._inPdf) return;
    const t = e.composedPath()[0]; if (editable(t) || typingIn()) return;
    let sel = []; try { sel = ann().getSelectedAnnotations() || []; } catch (x) {} if (!sel.length) return;
    e.preventDefault(); e.stopPropagation();
    const a = ann(); for (const s of sel) try { a.deleteAnnotation(s.object.pageIndex, s.object.id); } catch (x) {}
  }, true);
  return () => { removeEventListener('pointerup', finishSel, true); removeEventListener('pointercancel', finishSel, true); removeEventListener('pointerdown', outside, true); if (typeof offFt === 'function') offFt(); };
}

// ---- The chat beside the notes and readings works like the Zotero Agent panel (Nov 17, user): several chats per note with a History
// list (search, rename, delete), Copy / Save to note / Explain it better / Try again under each answer, what you are reading (the open
// reading, text you select in it, an area you box) goes with the next message, and Claude can highlight passages in the open PDF itself.
const ChatPrefs = {
  D: { follow: true, sel: true, area: true, enter: true, scroll: true, title: 'summary' },
  get(k) { const v = lsGet('nb.cp.' + k); if (v == null || v === '') return this.D[k]; return k === 'title' ? v : v === '1'; },
  set(k, v) { lsSet('nb.cp.' + k, k === 'title' ? String(v) : (v ? '1' : '0')); }
};
// each chat is kept with the note it was started in: docs/<note>/chat/<chat id> ("log": the one chat a note had before), so backups carry them
const Chats = {
  all: null, // every chat of every note once History has been opened: 'note|chat' → chat (kept up to date as chats are saved)
  key(c) { return c.doc + '|' + c.id; },
  lsKey(doc, id) { return id === 'log' ? 'nb.chat.' + doc : 'nb.chat.' + doc + '.' + id; },
  make(doc, id, v) {
    if (Array.isArray(v)) v = { msgs: v }; v = v || {}; const msgs = Array.isArray(v.msgs) ? v.msgs.slice() : []; const last = msgs[msgs.length - 1];
    const c = { doc, id, title: v.title || '', renamed: !!v.renamed, reading: v.reading || '', created: v.created || (msgs[0] && msgs[0].t) || '', updated: v.updated || (last && last.t) || '', msgs };
    msgs._c = c; return c;
  },
  fresh(doc) { return this.make(doc, uid('c'), { created: now() }); },
  async ofDoc(doc) {
    if (Store.mode === 'db') { try { return (await Store.db.collection('docs/' + doc + '/chat').get()).docs.map(d => this.make(doc, d.id, plainData(d))); } catch (e) { return []; } }
    const out = [], pre = 'nb.chat.' + doc;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== pre && !k.startsWith(pre + '.')) continue; try { out.push(this.make(doc, k === pre ? 'log' : k.slice(pre.length + 1), JSON.parse(localStorage.getItem(k)))); } catch (e) {} } } catch (e) {}
    return out;
  },
  save(c) {
    if (!c || !c.doc) return; const msgs = c.msgs.filter(x => !x.live).slice(-60).map(x => { const o = Object.assign({}, x); delete o.live; return o; }); if (!msgs.length) return;
    const o = { msgs, updated: c.updated || now(), created: c.created || now(), title: c.title || '', renamed: !!c.renamed, reading: c.reading || '' };
    if (Store.mode === 'db') Store.write('chat:' + c.doc + ':' + c.id, () => Store.db.doc('docs/' + c.doc + '/chat/' + c.id).set(o));
    else lsSet(this.lsKey(c.doc, c.id), JSON.stringify(o));
    if (this.all) this.all.set(this.key(c), c);
  },
  remove(c) {
    if (Store.mode === 'db') Store.write('chat:' + c.doc + ':' + c.id, () => Store.db.doc('docs/' + c.doc + '/chat/' + c.id).delete());
    else try { localStorage.removeItem(this.lsKey(c.doc, c.id)); } catch (e) {}
    if (this.all) this.all.delete(this.key(c));
  },
  async load() {
    if (this.all) return this.all; if (this._p) return this._p;
    return this._p = (async () => { const m = new Map(); const ids = [...state.docs.keys()].filter(id => { const d = state.docs.get(id); return d && !d.trashed && !d.folder; }); let k = 0;
      await Promise.all(Array.from({ length: Math.min(6, ids.length) }, async () => { while (k < ids.length) { const id = ids[k++]; for (const c of await this.ofDoc(id)) if (c.msgs.length) m.set(this.key(c), c); } }));
      this.all = m; this._p = null; return m; })();
  },
  title(c) { if (c.title) return c.title; const q = (c.msgs || []).find(x => x.role === 'user'); return q ? String(q.text).replace(/\s+/g, ' ').trim().slice(0, 60) : 'New chat'; }
};
// Claude's highlights: lines like [[highlight p.3 | exact words | note]] at the end of an answer (taken out of the text you see)
function takeMarks(t) {
  const marks = []; t = String(t || '').replace(/\[\[\s*highlight\s+p(?:age)?\.?\s*(\d+)\s*\|([^|\]]*)(?:\|([^\]]*))?\]\]/gi, (m, p, w, n) => { marks.push({ p: +p, q: w.trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, ''), note: (n || '').trim() }); return ''; });
  return { text: t.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), marks };
}
// Claude's page links: [[p.3 | exact words]] after a sentence reads "(p. 3)" everywhere; in the chat it is a link to those words
function takeCites(t) { const cites = []; t = String(t || '').replace(/\s*\[\[\s*p(?:age|\.)?\s*(\d+)\s*(?:\|([^\]]*))?\]\]/gi, (m, p, q) => { cites.push({ p: +p, q: (q || '').trim().replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').slice(0, 200) }); return ' (p. ' + (+p) + ')'; }); return { text: t, cites }; }
const CITE_RULE = t => '\n\nWhen a sentence of your answer rests on a place in "' + t + '", put this right after it: [[p.N | words]]. N is the PDF page number given here, and words are 3 to 10 words in a row copied exactly from that page, without formulas. It is shown as a small link to that place. Use at most 4. Never mention these links. For any other reading, name it and its page in words instead.';
// "(p. 3)" in an answer's HTML → a link to that page, and to the words it rests on when Claude gave them
function linkPages(h, cites, pages) { const left = (cites || []).slice(); return h.replace(/(<[^>]*>)|\((?:p\.|page)\s?(\d+)\)/g, (m, tag, p) => { if (tag || +p < 1 || +p > pages) return m; const i = left.findIndex(c => c.p === +p), c = i < 0 ? null : left.splice(i, 1)[0]; return '<button class="cite" data-cp="' + (+p) + '"' + (c && c.q ? ' data-cw="' + esc(c.q) + '"' : '') + ' title="' + esc(c && c.q ? '“' + c.q + '”' : 'Go to page ' + (+p)) + '">p. ' + (+p) + '</button>'; }); }
document.addEventListener('click', e => { const c = e.target.closest && e.target.closest('.cite[data-cp]'); if (!c || !Panel.reader) return; e.preventDefault(); e.stopPropagation(); Panel.showAt({ p: +c.dataset.cp, q: c.dataset.cw || '' }); }, true);
function stripHlTags(t) { t = takeCites(t).text; return takeMarks(String(t || '').replace(/\[\[[^\]]*\]?$/, '').replace(/\[$/, '')).text; } // (while it streams: a half-written one too)
const MARK_RULE = (t) => '\n\nYou can highlight passages in the reading they have open ("' + t + '"); each highlight appears on the PDF in green with your short note beside it. If they ask you to highlight, mark or underline, end your answer with one line per passage, at most 4:\n[[highlight p.N | words copied exactly from page N, 4 to 15 of them | a note of at most 12 words]]\nCopy the words character for character from the page text you were given (no "…", no paraphrase, no LaTeX, no line-break hyphens). Never mention these lines or that you highlighted anything; write nothing after them.';
const Panel = {
  tab: null, course: null, readings: [], reader: null, chat: [], unsubR: null,
  cview: 'chat', ctx: {}, noRead: false, histQ: '', // the chat's view (chat / hist / prefs); what goes with the next message
  slug(c) { return 'c-' + (String(c || 'none').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'none'); },
  scr: false,
  // the panel has two parts: the main one (readings / Ask / outline) on top and the scratch paper below; either or both can be open
  sync() {
    const any = !!(this.tab || this.scr), rp = $('rpanel'); rp.hidden = !any; document.querySelector('.body').classList.toggle('withpanel', any);
    rp.classList.toggle('hasmain', !!this.tab); rp.classList.toggle('hasscr', !!this.scr);
    const press = (id, on) => { const b = $(id); if (b) b.setAttribute('aria-pressed', String(!!on)); };
    press('readBtn', this.tab === 'read'); press('chatBtn', this.tab === 'chat'); if (document.body.classList.toggle('asktab', this.tab === 'chat') !== this._askOn) { this._askOn = this.tab === 'chat'; cmtInlineSync(); } if (this.tab !== 'note') SideNote.stop();
    this.head(); setTimeout(layoutCmts, 50);
  },
  // the panel's head: Ask | Reading, and what is open when it's neither (or the name of the reading)
  head() {
    document.querySelectorAll('#rtabs [data-ptab]').forEach(b => { b.setAttribute('aria-selected', String(b.dataset.ptab === this.tab)); b.tabIndex = b.dataset.ptab === this.tab || (b.dataset.ptab === 'chat' && !['chat', 'read'].includes(this.tab)) ? 0 : -1; });
    const t = this.tab === 'read' ? (this.reader && !this.page ? this.reader.title : this.curCourse()) : { outline: 'Outline', note: 'Side by side' }[this.tab] || ''; $('rtitle').textContent = t; $('rtitle').title = t;
  },
  open(tab, course) {
    if (tab === 'scratch') return this.openScr();
    this.tab = tab; if (course !== undefined) this.course = course === 'No course' ? '' : course;
    if (tab === 'read' && this.page) this.setPage(false); // (the reading that fills the main area comes over, beside the note)
    this.sync(); this.loadCourse(); this.render(); if (tab === 'read' && course === undefined) this.resume();
  },
  close() { this.tab = null; this.sync(); },
  openScr() { this.scr = true; this.sync(); Scratch.render($('rbody2')); },
  closeScr() { Scratch.flush(); this.scr = false; document.body.classList.remove('scrfull'); const fb = $('scrFull'); if (fb) fb.innerHTML = this.IC.big; this.sync(); },
  toggle(tab) { if (tab === 'scratch') return this.scr ? this.closeScr() : this.openScr(); if (this.tab === tab) this.close(); else this.open(tab); },
  curCourse() { const m = state.docs.get(state.docId); return this.course != null ? this.course : (m && m.course) || ''; },
  onDocChange() {
    if (this.page) this.closeReader(); Scratch.flush(); this.course = null; this.chat = null; const R = this.reader, id = state.docId;
    // a reading stays open while you stay in its course, unless this note was last read beside another one
    if (R) { const last = lsGet('nb.lastR.' + id); if (R.ckey !== this.slug(this.curCourse()) ? R.r.note !== id : last && last !== R.r.id) this.closeReader(); else lsSet('nb.lastR.' + id, R.r.id); }
    this.adopt(id); if (this.tab) { this.loadCourse(); this.render(); if (this.tab === 'read') this.resume(); } if (this.scr) Scratch.render($('rbody2')); },
  async loadCourse() {
    const c = this.curCourse(); const key = this.slug(c);
    if (this._loaded === key) return this._loadP; this._loaded = key; this.readings = []; this._readsOk = false;
    let done; this._loadP = new Promise(r => { done = r; });
    try {
      if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); this.readings = (d.exists && plainData(d).readings) || []; }
      else this.readings = JSON.parse(lsGet('nb.read.' + key) || '[]');
    } catch (e) {}
    if (this._loaded === key) { this._readsOk = true; SideReads.set(key, this.readings); }
    done(); this.render();
  },
  saveReadings() { const c = this.curCourse(); this.writeList(this.slug(c), c, this.readings); },
  loadChat() {
    const id = state.docId; if (this.chat && this.chatDoc === id) return this._chatP || Promise.resolve();
    // an answer still streaming for this note (you switched away and back): show that same conversation, it keeps filling in
    this.liveChat = this.liveChat || {}; if (this.liveChat[id]) { this.chat = this.liveChat[id]; this.chatDoc = id; return this._chatP = Promise.resolve(); }
    const c = Chats.fresh(id); this.chat = c.msgs; this.chatDoc = id; // a new chat, until this note's latest chat has loaded
    return this._chatP = (async () => {
      const list = (await Chats.ofDoc(id)).filter(x => x.msgs.length);
      if (state.docId !== id || this.chat !== c.msgs || c.msgs.length || this.liveChat[id]) return; // you moved on, started a chat or asked something meanwhile
      const best = list.sort((a, b) => String(b.updated).localeCompare(String(a.updated)))[0]; if (!best) return;
      this.chat = best.msgs; this.render(true); })();
  },
  saveChat() { this.saveChatFor(null, this.chat); },
  // saves one conversation (its note may no longer be open: an answer finishing after you switched notes); a streaming answer isn't saved half-done
  saveChatFor(id, chat) { const c = chat && chat._c; if (!c || !chat.some(x => !x.live)) return; c.updated = now(); Chats.save(c); },
  // a chat gets its name after the first answer: Claude's own summary, the reading open at the first question, or the question (Settings)
  async nameChat(c, q, a) {
    if (!c || c.renamed || c.title) return; const pref = ChatPrefs.get('title'); const fromQ = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    c.title = (pref !== 'question' && c.reading) || fromQ; Chats.save(c); if (this.chat === c.msgs) this.render(true);
    if (pref !== 'summary') return;
    try { const sample = await getSample(); if (!sample) return;
      const r = await sample('Give this conversation a title of 2 to 6 words, like a note title: no quotes, no full stop, in the language of the question. Reply with the title only.\n\nQuestion: ' + String(q).slice(0, 800) + '\n\nAnswer: ' + String(a || '').slice(0, 1500), { modelTier: window.__web ? 'quick' : 'default' });
      const t = String(r && r.text || '').split('\n')[0].replace(/^["“'*#\s]+|["”'*.\s]+$/g, '').trim();
      if (t && t.length <= 80 && !c.renamed) { c.title = t; Chats.save(c); if (this.chat === c.msgs) this.render(true); }
    } catch (e) {}
  },
  render(keep) {
    const host = $('rbody'); if (!this.tab || !host) return;
    this.head();
    if (this.tab === 'outline') { // the note's outline next to the note, so you can keep your place
      const obs = ordered().filter(b => b.kind === 'outline'); const maps = ordered().filter(b => b.type === 'ink' && b.ink && /^Outline map/.test(b.ink.cap || ''));
      host.innerHTML = '<div class="rpad routline">' + (obs.length ? obs.map(b => { const k = state.order.indexOf(b.id); const nx = state.blocks.get(state.order[k + 1]); const map = nx && maps.includes(nx) ? nx : null;
        return '<div class="view">' + viewHtml(b) + '</div>' + (map ? '<div class="view rmap"><div class="drawbox" data-omap="' + esc(map.id) + '"><canvas></canvas><svg class="dsvg" xmlns="http://www.w3.org/2000/svg"></svg></div></div>' : '') + '<button class="lnk muted" data-ojump="' + esc(b.id) + '">↓ In the note</button>'; }).join('<hr>')
        : '<button class="btn go" data-omake="1">✦ Make outline</button>') + '</div>';
      host.querySelectorAll('[data-omap]').forEach(bx => { const m = state.blocks.get(bx.dataset.omap); if (m) Ink.paint(bx, m.ink); });
      return;
    }
    if (this.tab === 'note') return SideNote.render(host);
    if (this.tab === 'read') {
      if (this.reader && !this.page) return this.renderReader();
      host.innerHTML = this.listHtml();
      return;
    }
    this.renderChat(host, keep);
  },
  renderChat(host, keep) {
    if (!host) return;
    if (this.cview === 'hist') return this.renderHist(host);
    if (this.cview === 'prefs') return this.renderPrefs(host);
    const m0 = $('msgs'); const st0 = keep && m0 ? m0.scrollTop : null;
    // the Ask box survives every re-render (an answer finishing, a reading loading): your half-typed question, caret and focus stay
    const ti0 = $('chatIn'); const dr = ti0 ? { v: ti0.value, a: ti0.selectionStart, b: ti0.selectionEnd, f: document.activeElement === ti0, h: ti0.style.height } : null; if (dr) this.draft = dr.v;
    this.loadChat();
    const msgs = this.chat || []; const meta = msgs._c; const rid = this.reader && this.reader.r && this.reader.r.id; const busy = msgs.some(x => x.live);
    let lastA = -1; msgs.forEach((x, k) => { if (x.role === 'assistant') lastA = k; });
    const boxLink = (x) => x.box && x.rid === rid ? '<button class="lnk boxlink" data-gobox="' + esc(x.box) + '">↗ show the box on the page</button>' : '';
    const atHtml = (x, k) => { const a = x.at; if (!a) return ''; const here = x.rid === rid, w = (a.q ? '<span class="mqt">“' + esc(a.q.slice(0, 160)) + '”</span> ' : a.r ? '<span class="mqt">Area</span> ' : '') + '<span>' + (here || !x.rt ? '' : esc(x.rt) + ', ') + 'p. ' + a.p + '</span>'; return here ? '<button class="mq" data-cx="goat" data-k="' + k + '" title="Show it on the page">' + w + '</button>' : '<div class="mq">' + w + '</div>'; };
    const pages = this.reader && this.reader.pdf ? this.reader.pdf.numPages : 0;
    const linked = (h, x) => x.rid && x.rid === rid && pages ? linkPages(h, x.cites, pages) : h;
    const userHtml = (x, k) => atHtml(x, k) + (/\$/.test(x.text) ? '<div class="view">' + textHtml(x.text) + '</div>' : esc(x.text).replace(/\n/g, '<br>')) + (x.ctx ? '<div class="mctx">' + x.ctx.map(esc).join(' · ') + '</div>' : '') + boxLink(x);
    const marksHtml = (x, k) => { const miss = x.markMiss ? (x.marks && x.marks.length ? ' · ' + x.markMiss + ' not found' : 'Couldn’t find ' + (x.markMiss > 1 ? 'the passages' : 'the passage') + ' to highlight in the reading.') : '';
      if (!x.marks || !x.marks.length) return miss ? '<div class="mmarks">' + miss + '</div>' : '';
      const here = x.rid === rid && Ann.rid === rid;
      return '<div class="mmarks">🖍 Highlighted in the reading: ' + x.marks.map(m => here ? '<button class="lnk" data-cx="gomark" data-bid="' + esc(m.bid) + '" title="Show it on the page">p. ' + m.p + '</button>' : 'p. ' + m.p).join(', ') + (here ? ' · <button class="lnk muted" data-cm="unmark" data-k="' + k + '" title="Remove these highlights">Undo</button>' : '') + miss + '</div>'; };
    const msgT = msgs.filter(x => !x.live).map(x => ({ me: x.role === 'user', text: x.text, mode: x.mode, bad: x.err }));
    const ansRow = (x, k) => x.live ? '' : x.err ? '<div class="mrow">' + (x.connect ? '<button class="lnk" data-cm="connect">Connect an AI</button>' : '') + '<button class="lnk" data-cm="retry" data-k="' + k + '">Try again</button></div>' :
      marksHtml(x, k) + (Ask.keeping('chat:' + k) ? Ask.keepHtml() : (k === lastA && !busy ? '<div class="achips">' + Ask.chips(msgT, '').map(m => '<button data-cm="mode" data-mode="' + m + '">' + Ask.MODES[m].label + '</button>').join('') + '</div>' : '') +
      '<div class="mrow"><button class="icb" data-cm="keep" data-k="' + k + '"' + Ask.says('Keep one line in your notes, in your words') + '>' + Ask.icon('line') + '</button>' +
      (x.saved ? '<button class="icb on" data-cm="opensaved" data-k="' + k + '"' + Ask.says('Saved. Show it in your notes') + '>' + Ask.icon('saved') + '</button>' : '<button class="icb" data-cm="ins" data-k="' + k + '"' + Ask.says('Add the whole answer to your notes') + '>' + Ask.icon('save') + '</button>') +
      '<button class="icb" data-cm="copy" data-k="' + k + '"' + Ask.says('Copy the answer') + '>' + Ask.icon('copy') + '</button>' +
      (k === lastA && !busy ? '<button class="icb" data-cm="retry" data-k="' + k + '"' + Ask.says('Ask the same question again') + '>' + Ask.icon('retry') + '</button>' : '') + '</div>');
    const head = '<div class="chead">' + (msgs.length && meta ? '<button class="ctitle" data-cx="rename" title="Rename this chat">' + inlineHtml(Chats.title(meta)) + '</button>' : '') +
      '<span class="grow"></span><button class="ib" data-cx="new" title="New chat" aria-label="New chat">＋</button><button class="ib" data-cx="hist" title="History" aria-label="History">' + Ask.icon('hist') + '</button><button class="ib" data-cx="prefs" title="Chat settings" aria-label="Chat settings">⚙</button>' + '</div>';
    const enter = ChatPrefs.get('enter');
    const tab = host.id === 'rbody', onPdf = this.page, put = keep && m0 && host.contains(m0) && !host.querySelector('.cren') ? h => patchHtml(host, h) : h => { host.innerHTML = h; }; keepFocus(() => { put('<div class="chat">' + (tab ? '<div class="athr" hidden></div><div class="athgrip" role="separator" aria-orientation="horizontal" aria-label="Resize the list of threads" title="Drag to resize, double-click to reset" tabindex="0"></div>' : '') + head + '<div class="msgs" id="msgs">' + (msgs.length ? msgs.map((x, k) => '<div class="msg ' + x.role + (x.err ? ' err' : '') + '" data-mk="' + k + '">' + (x.role === 'user' ? userHtml(x, k) : '<div class="view">' + (x.err ? esc(x.text) : linked(Ask.answerHtml(Object.assign({}, x, { id: 'm' + x.t, text: x.live ? stripHlTags(x.text) : normClaude(x.text) }), x.live), x)) + '</div>' + ansRow(x, k)) + '</div>').join('') :
      '<div class="achips">' + (onPdf ? [['What is the main idea of this page?', 'idea', 'Main idea'], ['Which terms on this page do I need to know? One line each.', 'line', 'Key terms'], ['Quiz me on this page', 'quiz', 'Quiz me']] : [['What is the main idea here?', 'idea', 'Main idea'], ['What should I review first?', 'retry', 'Review'], ['Quiz me on this note', 'quiz', 'Quiz me']]).map(q => '<button data-q="' + esc(q[0]) + '" title="' + esc(q[0]) + '">' + Ask.icon(q[1]) + q[2] + '</button>').join('') + '</div>') + '</div>' +
      '<div class="cin"><div class="cchips">' + this.chipsHtml() + '</div><div class="cbox"><textarea id="chatIn" rows="' + (onPdf ? 1 : 2) + '" placeholder="' + (onPdf ? 'Ask about this PDF…' : 'Ask about this note…') + '" aria-label="' + (onPdf ? 'Ask about this PDF' : 'Ask about this note') + '" title="Name the slides, the book or a page (e.g. “p. 114”) to have Claude read more of them"></textarea>' + (busy ? '<button class="csend" id="chatStop"' + Ask.says('Stop the answer') + '>' + Ask.icon('stop') + '</button>' : '<button class="csend" id="chatSend"' + Ask.says((this.chk ? 'Check' : 'Ask') + (enter ? ' (Enter)' : isMac ? ' (⌘ Enter)' : ' (Ctrl Enter)')) + '>' + Ask.icon('send') + '</button>') + '</div></div></div>'); if (tab) Ask.paintTab(true); });
    const cc = host.querySelector('.cchips'); if (cc) cc.hidden = !cc.innerHTML;
    const ti = $('chatIn'); if (ti && ti === ti0) ti.style.height = dr.h; else if (ti) { ti.value = this.draft || ''; if (dr && dr.h) ti.style.height = dr.h; if (dr && dr.f) { ti.focus({ preventScroll: true }); try { ti.setSelectionRange(dr.a, dr.b); } catch (e) {} } }
    const ms = $('msgs'); ms.scrollTop = st0 != null ? st0 : ms.scrollHeight; // a finished answer stays where you are reading
    if (st0 != null && m0 && m0.querySelector(':scope > .mpin')) { let k = msgs.length - 1; while (k >= 0 && msgs[k].role !== 'user') k--; if (k >= 0) { this.pinQ(k); ms.scrollTop = st0; } } // …and the question you asked doesn't jump away when it finishes
  },
  // the chips above the Ask box: what goes with your next message (× leaves it out)
  chipsHtml() {
    const R = this.reader, rid = R && R.r ? R.r.id : null, out = [];
    const chip = (k, label, tip) => '<span class="cchip" title="' + esc(tip || label) + '"><span>' + esc(label) + '</span><button data-cx="unchip" data-ch="' + k + '" aria-label="Leave out ' + esc(label) + '" title="Leave it out of the next message">×</button></span>';
    if (R && R.title && ChatPrefs.get('follow') && !this.noRead && !this.page && this.tab !== 'read') out.push(chip('read', '📄 ' + R.title, 'Claude sees the page you have open and can highlight passages in it'));
    const s = this.ctx.sel; if (s && s.rid === rid && ChatPrefs.get('sel')) out.push(chip('sel', '“' + s.t.slice(0, 80) + '” p. ' + s.p, '“' + s.t.slice(0, 300) + (s.t.length > 300 ? '…' : '') + '”'));
    const a = this.ctx.area; if (a && a.rid === rid && ChatPrefs.get('area')) out.push(chip('area', 'Area, p. ' + a.p, 'A picture of the area goes with your next message').replace('<span>', (a.url ? '<img alt="" src="' + a.url + '">' : '') + '<span>'));
    if (out.length && ((s && s.rid === rid) || (a && a.rid === rid))) for (const m of ['example', 'why']) out.push('<button class="cqm" data-cx="qm" data-mode="' + m + '">' + Ask.MODES[m].label + '</button>');
    return out.join('');
  },
  paintChips() { document.querySelectorAll('.cchips').forEach(el => {  el.innerHTML = this.chipsHtml(); el.hidden = !el.innerHTML; }); },
  // text you select in the reading goes with the next message
  async noteSel(R) {
    if (this.reader !== R || !ChatPrefs.get('sel')) return;
    let tool = null; try { const t = R.reg.getPlugin('annotation').provides().getActiveTool(); tool = t ? t.id : null; } catch (e) {} if (tool || R.boxOn) return; // (Highlight / Underline made a mark of it)
    const s = await this.epSelection(R); if (!s || s.t.length < 2 || this.reader !== R) return;
    this.ctx.sel = this.selCtx(R, s); this.paintChips();
  },
  // a highlight / underline you make goes with the next message too, quoted (the reader keeps the words it covers in custom.text)
  noteMark(R, o) {
    const t = o && o.custom && typeof o.custom.text === 'string' ? o.custom.text.replace(/\s+/g, ' ').trim() : '';
    if (!t || t.length < 2 || this.reader !== R || !ChatPrefs.get('sel')) return;
    this.ctx.sel = this.markCtx(R, o, t); this.paintChips();
  },
  // a passage as it goes with a question: its words, its page and where its lines are (page, x, y, width, height)
  selCtx(R, s) { const f = []; for (const g of s.f) for (const r of g.segmentRects && g.segmentRects.length ? g.segmentRects : [g.rect]) if (f.length < 40) f.push([g.pageIndex, r.origin.x, r.origin.y, r.size.width, r.size.height].map(v => +v.toFixed(1))); return { t: s.t.slice(0, 4000), p: s.p, p2: s.p2 || 0, f, rid: R.r.id }; },
  markCtx(R, o, t) { return Object.assign(this.selCtx(R, { t, p: (o.pageIndex | 0) + 1, f: [o] }), { hl: true }); },
  renderHist(host) {
    const f0 = host.querySelector('.hsearch'); const foc = !!(f0 && document.activeElement === f0);
    host.innerHTML = '<div class="chat"><div class="chead"><button class="ib" data-cx="back" title="Back to the chat (Esc)" aria-label="Back to the chat">‹</button><b class="ctitle">History</b></div><div class="hwrap"><input class="hsearch" type="search" placeholder="Search chats" aria-label="Search chats" spellcheck="false" value="' + esc(this.histQ || '') + '"><div class="hlist"><p class="hint">Loading…</p></div></div></div>';
    const inp = host.querySelector('.hsearch'); if (foc) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    Chats.load().then(() => { if (this.cview === 'hist' && host.contains(inp)) this.fillHist(host); });
  },
  fillHist(host) {
    const L = host.querySelector('.hlist'); if (!L || !Chats.all) return;
    const cur = this.chat && this.chat._c; if (cur && cur.msgs.length) Chats.all.set(Chats.key(cur), cur);
    for (const a of Object.values(this.liveChat || {})) if (a && a._c && a.length) Chats.all.set(Chats.key(a._c), a._c); // (an answer still being written)
    const q = (this.histQ || '').trim().toLowerCase();
    let list = [...Chats.all.values()].filter(c => c.msgs.length && !(state.docs.get(c.doc) || {}).trashed);
    if (q) list = list.filter(c => (Chats.title(c) + ' ' + c.msgs.map(x => x.text).join(' ')).toLowerCase().includes(q));
    list.sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
    if (!list.length) { L.innerHTML = '<p class="hint">' + (q ? 'No match' : 'No chats yet') + '</p>'; return; }
    const day = d => { const t = new Date(d); if (isNaN(t)) return 'Earlier'; const s = new Date(); s.setHours(0, 0, 0, 0); const n = Math.round((s - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : n < 7 ? 'This week' : 'Earlier'; };
    let out = '', g0 = '';
    for (const c of list) {
      const g = day(c.updated); if (g !== g0) { out += '<div class="hgrp">' + g + '</div>'; g0 = g; }
      const note = state.docs.get(c.doc), k = esc(Chats.key(c)), t = esc(Chats.title(c));
      out += '<div class="hrow' + (cur === c ? ' cur' : '') + '"><button class="hopen" data-cx="open" data-hk="' + k + '"><b>' + inlineHtml(Chats.title(c)) + '</b><span>' + esc(((note && note.title) || 'Untitled note') + (c.updated ? ' · ' + fmtAgo(c.updated) : '')) + '</span></button>' +
        '<button class="ib" data-cx="hren" data-hk="' + k + '" title="Rename" aria-label="Rename ' + t + '">✎</button><button class="ib" data-cx="hdel" data-hk="' + k + '" title="Delete" aria-label="Delete ' + t + '">🗑</button></div>';
    }
    L.innerHTML = out;
  },
  renderPrefs(host) {
    const sw = (k, t, h) => '<label class="prow" title="' + esc(h) + '"><span><b>' + t + '</b></span><input type="checkbox" class="pswitch" data-cp="' + k + '"' + (ChatPrefs.get(k) ? ' checked' : '') + '></label>';
    const tv = ChatPrefs.get('title'); const opt = (v, t) => '<option value="' + v + '"' + (tv === v ? ' selected' : '') + '>' + t + '</option>';
    host.innerHTML = '<div class="chat"><div class="chead"><button class="ib" data-cx="back" title="Back to the chat (Esc)" aria-label="Back to the chat">‹</button><b class="ctitle">Chat settings</b></div><div class="hwrap">' +
      '<div class="pcard"><h4>Goes with each message</h4>' +
      sw('follow', 'The page I’m reading', 'Attach the reading you have open (the page you are on) to each message, and let Claude highlight passages in it.') +
      sw('sel', 'Text I select', 'Text you select or highlight in the reading goes with the next message, quoted.') +
      sw('area', 'Areas I box', 'An area you box with ▭ Box goes with the next message as a picture. Its comment card stays as it is.') + '</div>' +
      '<div class="pcard"><h4>Chat</h4>' +
      sw('enter', 'Press Enter to send', 'On: Shift+Enter adds a line. Off: Enter adds a line; ⌘/Ctrl+Enter sends.') +
      sw('scroll', 'Scroll to the newest message on send', 'Off: the chat stays where you are reading.') +
      '<label class="prow col"><b>Name new chats by</b><select data-cp="title">' + opt('summary', 'Claude’s own summary') + opt('reading', 'The reading open at the first question') + opt('question', 'The first question’s text') + '</select></label></div>' +
      '</div></div>';
  },
  // the buttons in the chat's header, History and settings
  chatAct(k, el) {
    const busy = () => this.chat && this.chat.some(x => x.live);
    if (k === 'new') { if (busy()) { toast('Claude is still answering'); return; } const c = Chats.fresh(state.docId); this.chat = c.msgs; this.chatDoc = state.docId; this.cview = 'chat'; this.render(); const t = $('chatIn'); if (t) t.focus(); return; }
    if (k === 'hist' || k === 'prefs') { this.cview = k; this.render(); if (k === 'hist') { const s = document.querySelector('.hsearch'); if (s && !matchMedia('(hover:none)').matches) s.focus(); } return; }
    if (k === 'back') { this.cview = 'chat'; this.render(); return; }
    if (k === 'unchip') { const ch = el.dataset.ch; if (ch === 'read') this.noRead = true; else this.ctx[ch] = null; this.paintChips(); return; }
    if (k === 'qm') { this.send(Ask.MODES[el.dataset.mode].label, { mode: el.dataset.mode }); return; }
    if (k === 'goat') { const x = this.chat && this.chat[+el.dataset.k]; if (x && x.at) this.showAt(x.at); return; }
    if (k === 'gomark') { Ann.goBox(el.dataset.bid); return; }
    const c = k === 'rename' ? this.chat && this.chat._c : Chats.all && Chats.all.get(el.dataset.hk); if (!c) return;
    if (k === 'open') { if (this.chat !== c.msgs && busy()) { toast('Claude is still answering'); return; } this.chat = c.msgs; this.chatDoc = state.docId; this.cview = 'chat'; this.render(); return; }
    if (k === 'hdel') {
      if (c.msgs.some(x => x.live)) { toast('Claude is still answering in that chat'); return; }
      Chats.remove(c); if (this.chat === c.msgs) { const n = Chats.fresh(state.docId); this.chat = n.msgs; this.chatDoc = state.docId; }
      this.render(true); toast('Chat deleted', 'Undo', () => { Chats.save(c); this.render(true); }); return;
    }
    if (k === 'rename' || k === 'hren') {
      const inp = document.createElement('input'); inp.className = 'cren'; inp.value = Chats.title(c); inp.setAttribute('aria-label', 'Chat name');
      if (k === 'rename') el.replaceWith(inp); else { const w = document.createElement('div'); w.className = 'hedit'; w.appendChild(inp); el.closest('.hrow').querySelector('.hopen').replaceWith(w); }
      inp.focus(); inp.select(); let done = false;
      const fin = ok => { if (done) return; done = true; const v = inp.value.replace(/\s+/g, ' ').trim(); if (ok && v && v !== Chats.title(c)) { c.title = v.slice(0, 120); c.renamed = true; Chats.save(c); } this.render(true); };
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); fin(true); } else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); fin(false); } });
      inp.addEventListener('blur', () => fin(true)); return;
    }
  },
  // the question you just asked goes to the top of the chat and the answer fills in below it (Claude.ai / ChatGPT behaviour)
  pinQ(k) { const ms = $('msgs'); const q = ms && ms.querySelector('.msg[data-mk="' + k + '"]'); if (!q) return; let sp = ms.querySelector(':scope > .mpin'); if (!sp) { sp = document.createElement('div'); sp.className = 'mpin'; ms.appendChild(sp); }
    const a = ms.querySelector('.msg[data-mk="' + (k + 1) + '"]'); sp.style.height = Math.max(0, ms.clientHeight - q.offsetHeight - (a ? a.offsetHeight : 0) - 30) + 'px'; ms.scrollTop = q.offsetTop - 8; },
  stopChat() { const ac = this.aborts && this.chat && this.aborts.get(this.chat); if (ac) ac.abort(); },
  async send(q, opts) {
    q = (q || '').trim(); if (!q) return; const mode = opts && 'mode' in opts ? opts.mode : ''; 
    if (this.chat && this.chat.some(x => x.live)) { toast('Claude is still answering'); return; }
    // what goes with this message (the chips above the Ask box): the reading you have open, text you selected in it, an area you boxed
    const R0 = this.reader, rid0 = R0 && R0.r ? R0.r.id : null, noCtx = !!(opts && opts.noCtx);
    const useRead = !!(R0 && ChatPrefs.get('follow') && !this.noRead);
    const selC = !noCtx && ChatPrefs.get('sel') && this.ctx.sel && this.ctx.sel.rid === rid0 ? this.ctx.sel : null;
    const areaC = !noCtx && ChatPrefs.get('area') && this.ctx.area && this.ctx.area.rid === rid0 ? this.ctx.area : null;
    const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
    if (!noCtx) { this.ctx.sel = this.ctx.area = null; this.noRead = false; this.paintChips(); }
    // everything below belongs to the note you asked from, even if you switch notes before the answer is done
    const docId = state.docId; if (!this.chat || this.chatDoc !== docId) this.chat = null; await this.loadChat(); if (state.docId !== docId || this.chatDoc !== docId) return; // (the saved conversation is loaded first, so saving can't overwrite it)
    const chat = this.chat; const meta = chat._c; this.liveChat = this.liveChat || {}; this.liveChat[docId] = chat;
    if ((this.draft || '').trim() === q) { this.draft = ''; const ti = $('chatIn'); if (ti) { ti.value = ''; ti.style.height = ''; } }
    const focusB = (opts && opts.bid) || state.editing || selIds()[0] || null;
    const um = { role: 'user', text: q, t: now() }; const ans = { role: 'assistant', text: '', t: now(), live: 1 }; if (mode) um.mode = ans.mode = mode; const long = !mode && Ask.wantsMore(q); if (long) ans.long = 1; if (focusB) ans.bid = focusB;
    if (useRead || selC || areaC) { um.rid = ans.rid = rid0; um.rt = R0.title; if (selC) um.at = { p: selC.p, q: selC.t, f: selC.f }; else if (areaC) um.at = { p: areaC.p, r: areaC.r, f: areaC.f }; else if (!noCtx) um.at = { p: R0.page }; }
    let full = q; if (selC) full += '\n\n(They ' + (selC.hl ? 'highlighted' : 'selected') + ' this text in "' + R0.title + '", ' + (selC.p2 ? 'pp. ' + selC.p + '–' + selC.p2 : 'p. ' + selC.p) + ':)\n"' + selC.t + '"'; if (areaC) full += '\n\n(The picture attached is the area they boxed on p. ' + areaC.p + ' of "' + R0.title + '".)';
    if (full !== q) um.full = full;
    if (meta && !chat.some(x => x.role === 'user') && useRead) meta.reading = R0.title; // (for the chat's name)
    chat.push(um, ans); this.saveChatFor(docId, chat);
    const here = () => this.chat === chat && state.docId === docId;
    const bubble = () => here() ? document.querySelector('#msgs .msg[data-mk="' + chat.indexOf(ans) + '"] .view') : null;
    if (ChatPrefs.get('scroll')) { this.render(); if (here()) this.pinQ(chat.indexOf(um)); } else this.render(true);
    const ac = new AbortController(); (this.aborts = this.aborts || new WeakMap()).set(chat, ac);
    let lt = 0, tm = 0; const paint = () => { tm = 0; lt = performance.now(); const v = bubble(); if (v && ans.live) patchHtml(v, Ask.answerHtml(Object.assign({}, ans, { id: 'm' + ans.t, text: stripHlTags(ans.text) }), true)); };
    const fb = focusB ? state.blocks.get(focusB) : null;
    const nearB = focusB || (ordered().find(b => { const el = $('b-' + b.id); return el && el.getBoundingClientRect().bottom > 90; }) || {}).id; // nothing selected: the part of the note on screen
    let page = '';
    try { // the reading page you have open (wherever the reader is showing)
      const R = this.reader; if (useRead && R === R0 && R.pdf && R.page) { const at = selC || areaC, p = (at && at.p) || R.page; page = '\n\nThey have this reading open: "' + R.title + '" (' + R.pdf.numPages + ' pages), at page ' + p + '.';
        const t = await Promise.race([Ann.docText(R, p, at ? 40000 : 16000), new Promise(r => setTimeout(() => r(null), 4000))]); if (t && t.text) page += ' Its text' + (t.partial ? ', the pages nearest page ' + p : '') + ':\n<document>\n' + t.text + '</document>'; }
    } catch (e) {}
    // the course readings are always there for Claude (Nov 10: "why doesn't Ask Claude have access to my readings"): the pages that match the
    // question (and the last few questions — "read the slides" refers back), more of them when you name the book / slides / a page
    { const prevQ = chat.filter(x => x.role === 'user' && x !== um).slice(-3).map(x => x.text).join(' ');
      let shown = false; const t0 = setTimeout(() => { shown = true; ans.note = 'Looking in the readings…'; paint(); }, 400);
      if (!(selC || areaC) || Books.wants(q)) try { page += await Books.prompt(q, (fb ? blockPlain(fb) : '') + ' ' + prevQ, { full: Books.wants(q) }); } catch (e) {}
      clearTimeout(t0); delete ans.note; if (shown) paint(); }
    let imgs = null; if (areaC || selC) { try { const bl = await Ann.crop((areaC || selC).p, areaC ? areaC.r : this.around(R0, selC)); if (bl) imgs = [bl]; } catch (e) {} } // the area or the passage as a picture too: formulas don't come through as text
    const canMark = !!(/\b(highlight|mark|underline)/i.test(q) && useRead && R0.ep && R0.reg && Ann.data && Ann.rid === rid0);
    const sys = Ask.STYLE + '\n\nTheir notes:\n' + ctxClean(docContextNear(nearB, 12000)) + (fb ? '\nThey asked from this block: ' + blockPlain(fb).slice(0, 1200) : '') + page + (useRead ? CITE_RULE(R0.title) : '') + (canMark ? MARK_RULE(R0.title) : '');
    // history: earlier questions and answers, without failed answers (and the question that failed) or anything still streaming
    const hist = []; chat.forEach((x, k) => { if (x === um || x === ans || x.live || x.err) return; const nx = chat[k + 1]; if (x.role === 'user' && nx && nx.role === 'assistant' && nx.err) return; hist.push({ role: x.role, content: x.full || x.text }); });
    const input = []; for (const x of hist.slice(-10).concat([{ role: 'user', content: Ask.request(mode, full, long) }])) { const l = input[input.length - 1]; if (l && l.role === x.role) l.content += '\n\n' + x.content; else input.push(Object.assign({}, x)); }
    while (input.length && input[0].role !== 'user') input.shift();
    input[0].content = sys + '\n\n---\n\n' + input[0].content;
    let err = false;
    try {
      if (ac.signal.aborted) throw { code: 'stopped' };
      const stop = new Promise((_, rj) => ac.signal.addEventListener('abort', () => rj({ code: 'stopped' })));
      const r = await Promise.race([sample(input, { modelTier: window.__web && !long ? 'quick' : 'default', cache: false, signal: ac.signal, ...(imgs ? { images: imgs } : {}), onText: u => { if (ac.signal.aborted) return; ans.text = u.text; if (!tm) tm = setTimeout(paint, Math.max(0, 150 - (performance.now() - lt))); } }), stop]);
      ans.text = String(r.text || '').trim() || ans.text;
    } catch (e) { if (e && e.code === 'stopped') { ans.text = Ask.openCut(ans.text).trim(); if (ans.text) ans.text += ' …'; ans.stopped = 1; if (!ans.text) { ans.text = 'Stopped.'; err = true; } } else { const f = Ask.errInfo(e); ans.text = f.msg.replace(' Your question is saved.', ''); if (f.connect) ans.connect = 1; err = true; } }
    clearTimeout(tm);
    // Claude's highlights: taken out of the answer and put on the reading (still open on the same reading)
    if (!err) { const fg = Ask.fig.take(ans.text); if (fg.fig) { ans.fig = fg.fig; } ans.text = fg.text;
      const pic = Ask.takeSvg(ans.text); if (pic.svg) ans.svg = pic.svg; if (pic.svg || pic.bad) ans.text = pic.text || (pic.svg ? 'Here is the picture.' : 'The picture did not come out. Ask for it again.');
      const ct = takeCites(ans.text); ans.text = ct.text.trim(); if (ct.cites.length) ans.cites = ct.cites;
      const tk = takeMarks(ans.text); ans.text = tk.text || (tk.marks.length ? 'Highlighted in the reading.' : ans.text);
      if (tk.marks.length && canMark && !ans.stopped) { const r = await this.applyMarks(R0, tk.marks); if (r.out.length) ans.marks = r.out; if (r.miss) ans.markMiss = r.miss; } }
    delete ans.live; if (err) ans.err = 1; if (this.aborts.get(chat) === ac) this.aborts.delete(chat);
    if (this.liveChat[docId] === chat) delete this.liveChat[docId];
    this.saveChatFor(docId, chat); if (here()) this.render(true);
    if (!err && !ans.stopped) this.nameChat(meta, q, ans.text);
  },
  // the lines of a passage with some room around them, as a box on its page (fractions of the page's width)
  around(R, s) { const W = (this.epPageSize(R, s.p - 1) || { width: 612 }).width, H = (this.epPageSize(R, s.p - 1) || { height: 792 }).height, f = s.f.filter(x => x[0] === s.p - 1), x0 = Math.max(0, Math.min(...f.map(x => x[1])) - 12), y0 = Math.max(0, Math.min(...f.map(x => x[2])) - 12), x1 = Math.min(W, Math.max(...f.map(x => x[1] + x[3])) + 12), y1 = Math.min(H, Math.max(...f.map(x => x[2] + x[4])) + 12); return [x0 / W, y0 / W, (x1 - x0) / W, (y1 - y0) / W]; },
  // go to a passage and light it up for a moment, without marking the PDF. a: { p, f: its lines } or { p, q: its words }; quiet: only bring it into view
  async showAt(a, quiet) {
    if (!this.page && this.tab !== 'read') this.open('read'); const R = this.reader; if (!R || !R.reg) return; let f = a.f;
    if (!f && a.q) { const h = await this.epFind(R, a.p - 1, a.q); if (this.reader !== R) return; if (h) f = h.rects.map(r => [h.pageIndex, r.origin.x, r.origin.y, r.size.width, r.size.height]); }
    if (!f || !f.length) { if (R.page !== a.p) this.goPage(a.p); return; }
    const [i, x, y, w, h] = f[0], L = $('epLayer').getBoundingClientRect(), u = this.epScreenRect(R, i, { origin: { x, y }, size: { width: w, height: h } });
    if (!u || u.top < L.top + 8 || u.bottom > L.bottom - 24) { R.asked = i + 1; try { this.epScroll(R).scrollToPage({ pageNumber: i + 1, pageCoordinates: { x, y }, alignX: 50, alignY: 30, behavior: 'instant' }); } catch (e) {} }
    if (quiet) return; clearTimeout(R.glowT); R.glow = f; this.drawGlow(R); setTimeout(() => this.drawGlow(R), 150); R.glowT = setTimeout(() => { R.glow = null; this.drawGlow(R); }, 2500);
  },
  drawGlow(R) {
    const L = $('epLayer'); L.querySelectorAll('.epglow').forEach(x => x.remove()); if (this.reader !== R || !R.glow) return; const b = L.getBoundingClientRect();
    for (const [i, x, y, w, h] of R.glow) { const u = this.epScreenRect(R, i, { origin: { x, y }, size: { width: w, height: h } }); if (!u) continue; const d = document.createElement('div'); d.className = 'epglow'; Object.assign(d.style, { left: u.left - b.left - 2 + 'px', top: u.top - b.top - 1 + 'px', width: u.width + 4 + 'px', height: u.height + 2 + 'px' }); L.append(d); }
  },
  // highlights Claude asked for, on the open reading: green, with Claude's note in the comment column (Undo under the answer removes them)
  async applyMarks(R, list) {
    const out = []; let miss = 0;
    for (const m of list.slice(0, 6)) {
      if (this.reader !== R || !R.reg || !Ann.data || Ann.rid !== R.r.id) { miss++; continue; }
      const hit = await this.epFind(R, Math.max(0, (m.p | 0) - 1), m.q); if (!hit || this.reader !== R) { miss++; continue; }
      const rects = hit.rects, p = hit.pageIndex;
      const x0 = Math.min(...rects.map(r => r.origin.x)), y0 = Math.min(...rects.map(r => r.origin.y)), x1 = Math.max(...rects.map(r => r.origin.x + r.size.width)), y1 = Math.max(...rects.map(r => r.origin.y + r.size.height));
      const rc = { origin: { x: x0, y: y0 }, size: { width: x1 - x0, height: y1 - y0 } }; const aid = crypto.randomUUID ? crypto.randomUUID() : uid('a');
      try { this.epAnn(R).createAnnotation(p, { type: R.EP.PdfAnnotationSubtype.HIGHLIGHT, id: aid, pageIndex: p, rect: rc, segmentRects: rects, strokeColor: this.EPC.hl.green, color: this.EPC.hl.green, opacity: 0.5, contents: m.note ? '✦ ' + m.note : '', author: 'Claude', flags: ['print'], created: new Date() }); } catch (e) { console.warn('Claude highlight', e); miss++; continue; }
      const sz = this.epPageSize(R, p); const W = sz ? sz.width : 612;
      const b = { id: uid('b'), p: p + 1, r: [x0 / W, y0 / W, (x1 - x0) / W, (y1 - y0) / W].map(v => +v.toFixed(5)), kind: 'note', who: 'claude', sel: true, quote: m.q, text: m.note || 'Highlighted from the chat', t: now(), created: now(), aid };
      Ann.data.box.push(b); out.push({ p: p + 1, bid: b.id });
    }
    if (out.length) { Ann.save(); Ann.renderCmts(); }
    return { out, miss };
  },
  // where words are on a page (PDFium's own text search: the rectangles it returns are the ones a highlight needs). The cited page first,
  // then the whole reading; a long quote that isn't found is tried again with its first 10, 6, 4 words
  async epFind(R, pi, q) {
    let eng = null, doc = null; try { eng = R.reg.getEngine(); doc = R.reg.getPlugin('document-manager').provides().getActiveDocument(); } catch (e) {} if (!eng || !doc || !eng.searchAllPages) return null;
    const run = (d, kw) => new Promise(res => { try { const t = eng.searchAllPages(d, kw); if (t && t.wait) t.wait(r => res((r && r.results) || []), () => res([])); else res([]); } catch (e) { res([]); } });
    const words = String(q || '').replace(/[“”"…]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean); if (!words.length || (words.length < 2 && words[0].length < 6)) return null;
    const tries = [words.join(' ')]; for (const n of [10, 6, 4]) if (words.length > n) tries.push(words.slice(0, n).join(' '));
    const page = doc.pages && doc.pages[pi]; const ok = h => h && h.rects && h.rects.length;
    if (page) for (const kw of tries) { const h = (await run(Object.assign({}, doc, { pages: [page] }), kw)).find(x => x.pageIndex === pi && ok(x)); if (h) return h; }
    for (const kw of tries.slice(0, 2)) { const all = (await run(doc, kw)).filter(ok).sort((a, b) => Math.abs(a.pageIndex - pi) - Math.abs(b.pageIndex - pi)); if (all.length) return all[0]; }
    return null;
  },
  // ---- the reader. EmbedPDF draws the pages (it runs PDFium, the engine in Chrome's PDF viewer, as WebAssembly); its own toolbars are
  // hidden and the notebook's one small toolbar works it. Marks are saved INTO a copy of the PDF (r.ann); the file you added is kept.
  // ---- the readings of a course: courses/<course> { readings }. Notes without a course share "c-none"; a PDF added from such a note
  // belongs to that note (r.note) and moves along when the note is given a course.
  async readList(key) {
    if (this._loaded === key && this._readsOk) return this.readings;
    try { if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); return (d.exists && plainData(d).readings) || []; } return JSON.parse(lsGet('nb.read.' + key) || '[]'); } catch (e) { return []; }
  },
  async writeList(key, name, list) {
    if (this._loaded === key) this.readings = list; SideReads.set(key, list);
    if (Store.mode !== 'db') { lsSet('nb.read.' + key, JSON.stringify(list)); setSave('ok'); return; }
    let old = {}; try { const d = await Store.db.doc('courses/' + key).get(); if (d.exists) old = plainData(d); } catch (e) {}
    Store.write('course:' + key, () => Store.db.doc('courses/' + key).set(Object.assign({}, old, { name: old.name || name, readings: list, updated: now() })));
  },
  // the readings to list beside this note
  shown() { return this.curCourse() ? this.readings : this.readings.filter(r => !r.note || r.note === state.docId || !state.docs.has(r.note)); },
  async adopt(docId) { // the note has a course now: the PDFs added to it before come along, with their comments
    const m = state.docs.get(docId), c = m && m.course; if (!c) return; const from = this.slug(''), to = this.slug(c);
    const list = await this.readList(from), mine = list.filter(r => r.note === docId); if (!mine.length || this._adopting) return;
    this._adopting = true;
    try {
      Ann.flush(); const dst = (await this.readList(to)).slice();
      for (const r of mine) {
        if (Store.mode === 'db') { await (Store.chains['ann:' + r.id] || 0); const d = await Store.db.doc('courses/' + from + '/ann/' + r.id).get(); if (d.exists) await Store.db.doc('courses/' + to + '/ann/' + r.id).set(plainData(d)); }
        else { const v = lsGet('nb.ann.' + from + '.' + r.id); if (v) lsSet('nb.ann.' + to + '.' + r.id, v); }
        const x = Object.assign({}, r); delete x.note; dst.push(x);
        const R = this.reader; if (R && R.r.id === r.id) { R.r = x; R.course = c; R.ckey = to; this.course = null; }
      }
      await this.writeList(to, c, dst); await this.writeList(from, '', list.filter(r => r.note !== docId));
      this.render(true);
    } catch (e) { console.warn('readings', e); } finally { this._adopting = false; }
  },
  // which course a reading is in (this one first), or null when it's gone
  async courseOf(rid) { for (const c of new Set([this.curCourse(), ...courseNames(), ''])) if ((await this.readList(this.slug(c))).some(r => r.id === rid)) return c; return null; },
  // ---- adding PDFs (and pictures, which become a PDF of their own): the button, or dropped anywhere on the page
  async addPdf(files) {
    files = [].concat(files || []).filter(Boolean); if (!files.length) return;
    if (!Store.assets) { toast('This browser isn’t letting the notebook store files (a private window, perhaps).'); return; }
    const pics = files.filter(f => /^image\//.test(f.type)), pdfs = files.filter(f => !pics.includes(f)); let first = null;
    if (!this.reader || this.reader.ckey !== this.slug(this.curCourse())) this.course = null;
    if (this.tab !== 'read' && !this.page) this.open('read'); await this.loadCourse(); const key = this.slug(this.curCourse()), docId = state.docId;
    if (pics.length) { try { toast('Adding…'); const pg = await Promise.all(pics.map(picPage)); pdfs.push(new File([makePdf(pg)], pics[0].name.replace(/\.\w+$/, '') + (pics.length > 1 ? ' + ' + (pics.length - 1) : '') + '.pdf', { type: 'application/pdf' })); } catch (e) { toast('Couldn’t read ' + (pics.length > 1 ? 'those pictures' : 'that picture') + '.'); } }
    for (const file of pdfs) {
      const title = file.name.replace(/\.pdf$/i, ''); const had = this.readings.find(r => r.kind !== 'link' && r.size === file.size && (r.file || r.title) === title && !r.missing);
      if (had) { first = first || had; continue; } // the same file again: open the one you have
      if (file.size > 150 * 1024 * 1024) { toast('“' + title + '” is over 150 MB. Split it, or add the chapters separately.'); continue; }
      if (!/^%PDF-/.test((await file.slice(0, 1024).text()).replace(/^[^%]*/, ''))) { toast('“' + file.name + '” isn’t a PDF or a picture.'); continue; }
      try {
        const up = await Store.assets.upload(file, { type: 'application/pdf' });
        const r = { id: uid('r'), kind: 'pdf', title, asset: up.id, size: file.size, added: now() }; if (!this.curCourse() && docId) r.note = docId;
        const list = (await this.readList(key)).concat([r]); await this.writeList(key, this.curCourse(), list); first = first || r;
      } catch (e) { toast('Couldn’t store the PDF' + (e && (e.name === 'QuotaExceededError' || e.code === 'quota_exceeded') ? ': this browser’s storage is full.' : '.')); }
    }
    if (first && this.slug(this.curCourse()) === key) await this.openReader(this.readings.find(r => r.id === first.id) || first, this.page); else this.render();
  },
  pickPdf() { const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/pdf,.pdf,image/*'; i.multiple = true; i.id = 'pdfIn'; i.hidden = true; document.body.appendChild(i); i.onchange = () => { this.addPdf([...i.files]); i.remove(); }; i.oncancel = () => i.remove(); i.click(); },
  // put a reading's PDF back (after a backup without the PDFs): same reading, new file
  reuploadPdf(r) {
    const i = document.createElement('input'); i.type = 'file'; i.accept = 'application/pdf,.pdf';
    i.onchange = async () => {
      const file = i.files && i.files[0]; if (!file || !Store.assets) return;
      try {
        const up = await Store.assets.upload(file, { type: 'application/pdf' });
        const x = this.readings.find(y => y.id === r.id) || r; x.asset = up.id; x.size = file.size; for (const k of ['ann', 'annAt', 'missing', 'pages']) delete x[k];
        this.saveReadings(); if (this.reader && this.reader.r.id === x.id) await this.openReader(x, this.page); else this.render();
      } catch (e) { toast('Couldn’t store the PDF.'); }
    };
    i.click();
  },
  // taken off the list at once, with Undo; its files go once Undo is no longer offered
  async removeReading(g, id) {
    const c = g === 'No course' ? '' : g, key = this.slug(c), list = await this.readList(key), k = list.findIndex(x => x.id === id); if (k < 0) return; const r = list[k];
    if (this.reader && this.reader.r.id === id) this.closeReader();
    await this.writeList(key, c, list.filter(x => x.id !== id)); this.render(); let undone = false;
    toast('Removed “' + r.title + '”', 'Undo', async () => { undone = true; const l = (await this.readList(key)).slice(); l.splice(Math.min(k, l.length), 0, r); await this.writeList(key, c, l); this.render(); });
    setTimeout(async () => { if (undone) return; const used = new Set(); for (const n of [...courseNames(), '']) for (const x of await this.readList(this.slug(n))) { used.add(x.asset); used.add(x.ann); }
      for (const a of [r.asset, r.ann]) if (a && !used.has(a)) this.dropAsset(a); }, 30000);
  },
  listHtml() {
    const g = this.curCourse(), L = this.shown();
    return '<div class="rpad rdlist">' + L.map(r => { const link = r.kind === 'link'; const pg = +lsGet('nb.rp.' + r.id) || 0;
      return '<div class="ritem"><button class="docitem" data-r="' + esc(r.id) + '"><b>' + esc(r.title) + '</b><span>' + (r.missing ? 'PDF not here' : esc(link ? r.url.replace(/^https?:\/\//, '') : [pg > 1 ? 'p. ' + pg : '', r.pages ? (pg > 1 ? 'of ' : '') + r.pages + (pg > 1 ? '' : ' pages') : ''].join(' ').trim())) + '</span></button>' +
        (r.missing ? '<button class="btn" data-rup="' + esc(r.id) + '">Add the PDF again</button>' : '') + '<button class="more" data-srm="' + esc(r.id) + '" data-scourse="' + esc(g || 'No course') + '" aria-label="Options for ' + esc(r.title) + '">⋯</button></div>'; }).join('') +
      '<div class="rdadd' + (L.length ? '' : ' big') + '">' + (L.length ? '' : '<div class="rdpic" aria-hidden="true"></div>') + '<button class="btn' + (L.length ? '' : ' go') + '" id="addPdf">Add a PDF</button><button class="ib" id="addLink" title="Add a web link" aria-label="Add a web link">' + this.IC.link + '</button></div></div>';
  },
  // a reading picked in the left list opens in the main area, in place of the note; `panel`: in the right panel, beside the note
  async openReading(course, rid, panel, page) {
    const c = course === 'No course' ? '' : (course || ''); const R = this.reader;
    if (R && R.r.id === rid) { if (panel && this.page) this.setPage(false); else if (!panel) this.setPage(true); if (panel && this.tab !== 'read') this.open('read'); if (page) this.goPage(page); return; }
    this.course = this.slug(this.curCourse()) !== this.slug(c) ? c : this.course;
    if (panel) { this.tab = 'read'; this.sync(); } await this.loadCourse();
    const r = this.readings.find(x => x.id === rid); if (!r) { this.render(); toast('Couldn’t find that reading'); return; }
    await this.openReader(r, !panel, page);
  },
  // a "p. 12" in the notes (b.pg: { r: reading, p: page }): the slide it was written beside
  async openSource(s) { const c = await this.courseOf(s.r); if (c == null) { toast('That reading is no longer in this notebook'); return; } await this.openReading(c, s.r, true, s.p); },
  // the reading that was open as a page when the notebook was last closed
  async restorePage() {
    let v = null; try { v = JSON.parse(lsGet('nb.lastRead') || 'null'); } catch (e) {} if (!v || !v.r) return;
    if (this.slug(this.curCourse()) !== this.slug(v.c || '')) this.course = v.c || ''; await this.loadCourse();
    const r = this.readings.find(x => x.id === v.r && x.kind !== 'link'); if (!r) { lsSet('nb.lastRead', ''); return; }
    if (!this.reader) await this.openReader(r, true);
  },
  // the reading last open beside this note: the Reading tab goes straight back to it
  async resume() {
    const id = lsGet('nb.lastR.' + state.docId), doc = state.docId; if (!id || this.reader) return; await this.loadCourse();
    const r = this.shown().find(x => x.id === id && x.kind !== 'link' && !x.missing); if (r && !this.reader && this.tab === 'read' && state.docId === doc) this.openReader(r);
  },
  view(id) { try { return JSON.parse(lsGet('nb.rv.' + id) || '{}') || {}; } catch (e) { return {}; } }, // where you were in it: { y: how far down the page (points), z / zm: zoom in the panel / main area }
  setView(R, o) { lsSet('nb.rv.' + R.r.id, JSON.stringify(Object.assign(this.view(R.r.id), o))); },
  async openReader(r, page, at) {
    if (r.kind === 'link') { window.open(r.url, '_blank', 'noopener'); return; }
    this.closeReader(); const v = this.view(r.id);
    this.reader = { r, title: r.title, page: at || +(lsGet('nb.rp.' + r.id) || 1), y: at ? 0 : v.y || 0, pdf: null, txt: [], ep: true, course: this.curCourse(), ckey: this.slug(this.curCourse()) };
    const R = this.reader; this.page = !!page; if (!page) { this.tab = 'read'; lsSet('nb.lastR.' + state.docId, r.id); this.sync(); } this.pgMode(); this.renderReader(); Ann.load(r.id); renderSide();
    try {
      const get = async (id) => { if (!id) return null; try { const res = await fetch(BLOB(id)); return res.ok ? await res.arrayBuffer() : null; } catch (e) { return null; } };
      const buf = r.missing ? null : ((await get(r.ann)) || (await get(r.asset))); if (this.reader !== R) return;
      if (!buf || !buf.byteLength) { this.epMissing(R); return; }
      R.bytes = buf.byteLength; await this.mountEP(R, buf); if (this.reader !== R || !R.docId) return;
      this.pgHook(R); const n = this.epDoc(R).pageCount; R.pdf = { numPages: n };
      if (r.pages !== n) { r.pages = n; this.saveReadings(); } this.rdBar(); if (this.tab === 'chat') this.render(true); /* (page links in the chat work from here) */ if (R.page > n) R.page = n;
      const t = await this.pageText(R.page - 1); if (this.reader === R) R.scan = !t.raw.trim(); // (a scanned page or a picture: no words to select)
    } catch (e) { console.error('reader', e); this.epSay(R, e && /password/i.test(String(e.message || e.reason && e.reason.message || '')) ? 'This PDF is locked. Add an unlocked copy.' : 'This PDF couldn’t be opened.'); }
  },
  epMissing(R) {
    const L = $('epLayer'); if (!L || this.reader !== R) return;
    L.innerHTML = '<div class="epsay"><p><b>This PDF isn’t here.</b> Your comments are kept.</p><button class="btn go" data-epx="up">Add the PDF again</button></div>';
    L.querySelector('[data-epx="up"]').onclick = () => this.reuploadPdf(R.r); this.syncEp();
  },
  epSay(R, msg) { const L = $('epLayer'); if (L && this.reader === R) L.innerHTML = '<div class="epsay"><p>' + esc(msg) + '</p></div>'; },
  closeReader() {
    const R = this.reader; if (!R) return; Ann.closePop(); Ann.flush(); Ann.rid = null; Ann.data = null; clearTimeout(R.vt); PdfBub.hide();
    this.reader = null; if (this.page) { this.page = false; this.pgMode(); } this.syncEp(); setTimeout(renderSide, 0);
    const done = () => { (R.off || []).forEach(f => { try { f(); } catch (e) {} }); try { if (R.host) (R.host.closest('.epbox') || R.host).remove(); } catch (e) {} };
    if (R.dirty || R.saving) Promise.resolve(this.saveMarks(R, true)).catch(() => {}).finally(done); else done();
  },
  // ---- the reading in the main area: the PDF in the paper's column, its comments in the margin next to their marks. The viewer itself
  // never moves in the page (its layer is laid over whichever spot shows the reading), so going between the two keeps your marks as they are
  page: false,
  rq(sel) { const h = this.page ? $('pgread') : $('rbody'); return (h && h.querySelector(sel)) || null; },
  pgMode() {
    const on = !!(this.page && this.reader); const B = document.body; const was = B.classList.contains('pdfpage');
    if (on && !was) { if (state.editing) stopEdit(); clearSel(); this._nsTop = $('scroll').scrollTop; this._nsDoc = state.docId; } // (the note stays loaded underneath, untouched)
    B.classList.toggle('pdfpage', on); $('pgread').hidden = !on;
    if (on) lsSet('nb.lastRead', JSON.stringify({ c: this.reader.course || '', r: this.reader.r.id }));
    else { $('pgread').innerHTML = ''; if (was) { lsSet('nb.lastRead', ''); if (this._nsDoc === state.docId) $('scroll').scrollTop = this._nsTop || 0; setTimeout(layoutCmts, 30); } }
  },
  setPage(on) {
    const R = this.reader; if (!R || !!on === this.page) return; PdfBub.hide(); const pop = document.querySelector('.annpop.pcpop'), cid = Ann.pgAct || (pop && pop.dataset.abox); Ann.closePop(); Ann.pgAct = null;
    this.page = !!on; this.pgMode();
    if (on) { if (this.tab === 'read') this.close(); this.renderReader(); } else { this.tab = 'read'; lsSet('nb.lastR.' + state.docId, R.r.id); this.sync(); this.render(); }
    this.syncEp(); this.rdBar(); this.placeView(R); renderSide(); if (cid) Ann.showPop(cid); // (the comment you are in comes along)
  },
  // zoom as you left it (panel and main area each have their own), and back to the same spot on the same page
  placeView(R) {
    const v = this.view(R.r.id), z = (this.page ? v.zm : v.z) || 'fit-width', p = R.page || 1, y = R.y || 0; R.pgOk = false; clearInterval(R.tk);
    const go = () => { try { const Z = this.epZ(R); if (Z.getState().zoomLevel !== z) Z.requestZoom(z); this.epScroll(R).scrollToPage({ pageNumber: p, pageCoordinates: { x: 0, y }, alignX: 0, alignY: 0, behavior: 'instant' }); } catch (e) {} };
    // (the pages are laid out a little later, and that fits the width and scrolls back to the top: ask until it lands)
    R.asked = p; const see = () => { if (R.box) { R.box.style.opacity = ''; R.box = null; } }; let ok = 0, n = 0; R.tk = setInterval(() => { let cur = 0; try { if (this.epZ(R).getState().zoomLevel === z) cur = this.curPage(R); } catch (e) {}
      if (R.lay && cur === p) see();
      if (this.reader !== R || ++n > 60 || (R.lay && ok >= 4)) { see(); clearInterval(R.tk); if (this.reader === R) { R.pgOk = true; this.rdBar(); } return; }
      if (cur === p && ok) ok++; else { ok = cur === p ? 1 : 0; go(); } }, 60); go();
  },
  // the page you're on: the one you asked for while it's in view, else the first that shows for the most part
  curPage(R) {
    const m = this.epScroll(R).getMetrics().pageVisibilityMetrics, f = x => { const s = this.epPageSize(R, x.pageNumber - 1); return x.original.visibleHeight / ((s && s.height) || 1); }; if (!m.length) return R.page;
    const a = m.find(x => x.pageNumber === R.asked); if (a && (a.original.pageY < 40 || f(a) > 0.6)) return R.asked;
    return (m.find(x => f(x) > 0.6) || m.reduce((p, x) => x.original.visibleHeight > p.original.visibleHeight ? x : p)).pageNumber;
  },
  // what follows the viewer: the page number, the comment cards, the little bar over a selection
  pgHook(R) {
    const on = (f) => { if (typeof f === 'function') (R.off = R.off || []).push(f); };
    const moved = () => { if (this.reader !== R) return; cancelAnimationFrame(this._pgRaf); this._pgRaf = requestAnimationFrame(() => { if (this.reader !== R) return; if (this.page) Ann.layoutPg(); else Ann.follow(); Ann.drawPins(); PdfBub.follow(R); if (R.glow) this.drawGlow(R); });
      if (!R.pgOk) return; clearTimeout(R.vt); R.vt = setTimeout(() => { try { const m = this.epScroll(R).getMetrics().pageVisibilityMetrics.find(x => x.pageNumber === R.page); if (m) { R.y = Math.round(m.original.pageY); this.setView(R, { y: R.y }); } } catch (e) {} }, 350); };
    const paged = () => { let p = 0; try { p = this.curPage(R); } catch (e) {} if (!p || this.reader !== R || !R.pgOk || p === R.page) return; R.page = p; lsSet('nb.rp.' + R.r.id, p); this.rdBar(); };
    const S0 = R.reg.getPlugin('scroll').provides(), S = this.epScroll(R), Z = this.epZ(R);
    on(S.onScroll && S.onScroll(() => { paged(); moved(); })); on(S.onLayoutChange && S.onLayoutChange(moved));
    on(S0.onPageChange && S0.onPageChange(paged));
    on(Z.onStateChange && Z.onStateChange(() => { this.rdBar(); moved(); }));
    try { const P = R.reg.getPlugin('selection').provides(); const Q = P.forDocument ? P.forDocument(R.docId) : P;
      on(Q.onEndSelection && Q.onEndSelection(() => setTimeout(() => { PdfBub.sel(R); this.noteSel(R); }, 0)));
      on(Q.onSelectionChange && Q.onSelectionChange(sel => { if (!sel && PdfBub.kind === 'sel') PdfBub.hide(); }));
      on(Q.onMarqueeEnd && Q.onMarqueeEnd(ev => { if (this.reader === R && ev && ev.rect && !(R.boxOn || this.toolId(R))) this.areaMade(R, ev.pageIndex, ev.rect); })); } catch (e) {} // (a drag that starts on no text: that part of the page)
    this.placeView(R);
  },
  epDoc(R) { return (R || this.reader).reg.getPlugin('document-manager').provides().getActiveDocument(); },
  epZ(R) { const Z = R.reg.getPlugin('zoom').provides(); return Z.forDocument ? Z.forDocument(R.docId) : Z; },
  epVp(R) { R = R || this.reader; const V = R.reg.getPlugin('viewport').provides(); return V.forDocument ? V.forDocument(R.docId) : V; },
  // a rectangle on a page (page units) → where it is on screen now
  epScreenRect(R, pi, rc) {
    try { const S = this.epScroll(R); const p = S.getRectPositionForPage(pi, rc); if (!p) return null; const c = this.epContent(R); let x, y;
      if (c) { const cb = c.getBoundingClientRect(); x = cb.left + p.origin.x; y = cb.top + p.origin.y; }
      else { const vm = this.epVp(R).getMetrics(); const L = $('epLayer').getBoundingClientRect(); x = L.left + 10 + p.origin.x - vm.scrollLeft; y = L.top + 10 + p.origin.y - vm.scrollTop; }
      return { left: x, top: y, width: p.size.width, height: p.size.height, right: x + p.size.width, bottom: y + p.size.height }; } catch (e) { return null; }
  },
  // the viewer's scrolling box and the pages' box in it (positions on pages are measured from the latter)
  epContent(R) { const c = R._epC; if (c && c.isConnected) return c; R._epC = null; try { const root = R.host.shadowRoot; const sc = [...root.querySelectorAll('div')].find(e => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.firstElementChild); R._epC = sc ? sc.firstElementChild : null; } catch (e) {} return R._epC; },
  epScreenY(R, pi, fy) { const sz = this.epPageSize(R, pi); if (!sz) return null; const r = this.epScreenRect(R, pi, { origin: { x: 0, y: fy * sz.width }, size: { width: 1, height: 1 } }); return r ? r.top : null; },
  // ---- the toolbar: the same one in the panel and in the main area
  IC: (() => { const s = (d, x) => '<svg viewBox="0 0 18 18" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; return {
    back: s('<path d="M11 4 6 9l5 5"/>'), find: s('<circle cx="8" cy="8" r="4.7"/><path d="m11.6 11.6 3.6 3.6"/>'), area: s('<path d="M3 6V4.2C3 3.5 3.5 3 4.2 3H6M12 3h1.8c.7 0 1.2.5 1.2 1.2V6M15 12v1.8c0 .7-.5 1.2-1.2 1.2H12M6 15H4.2c-.7 0-1.2-.5-1.2-1.2V12"/>'),
    highlight: s('<path d="m10.5 2.8 4 4-6 6h-4v-4z"/><path d="M3 16h10" stroke="var(--ehl,#FFE14D)" stroke-width="3"/>'), ink: s('<path d="m11.5 3 3.5 3.5L7 14.5H3.5V11z"/><path d="M9.5 15.5h5" stroke="var(--eink,#c8322b)" stroke-width="2"/>'),
    big: s('<path d="M10.5 3H15v4.5M7.5 15H3v-4.5M15 3l-5 5M3 15l5-5"/>'), side: s('<rect x="2.5" y="3.5" width="13" height="11" rx="1.5"/><path d="M10 3.5v11"/>'), del: s('<path d="M3.5 5h11M7 5V3.5h4V5M5 5l.7 9.5h6.6L13 5"/>'), undo: s('<path d="M6 4.5 3 7.5l3 3"/><path d="M3 7.5h7.5a4 4 0 0 1 0 8H8"/>'), redo: s('<path d="m12 4.5 3 3-3 3"/><path d="M15 7.5H7.5a4 4 0 0 0 0 8H10"/>'), erase: s('<path d="m10 3.5 5 5-6 6H6l-3-3z"/><path d="m6.5 7 5 5"/>'), cmt: s('<path d="M3 3.5h12v8.5H8.5l-3 2.7V12H3z"/>'),
    note: s('<path d="M10 3H4v12h10V9"/><path d="M15.5 2.5 9 9M9 5.2V9h3.8"/>'), under: s('<path d="M5.5 3v5a3.5 3.5 0 0 0 7 0V3M4 15h10"/>'), marker: s('<path d="M2.5 9c2-5 4 5 6.5 0s4.500 4 6.500-.5" stroke-width="4" opacity=".45"/>'), text: s('<path d="M4 5V3.500h10V5M9 3.500v11M7 14.500h4"/>'),
    pnum: s('<path d="M3 4h7M3 8h7M3 12h5"/><rect x="12" y="6" width="4" height="5" rx="1"/>'), make: s('<path d="M3 3h5v12H3zM11 5h4M11 9h4M11 13h4"/>'), save: s('<path d="M9 3v8M5.500 8 9 11.500 12.500 8M3.500 15h11"/>'), link: s('<path d="m7.500 10.500 3-3M8 5.500l1.700-1.700a3 3 0 0 1 4.500 4.500L12.500 10M10 12.500l-1.700 1.700a3 3 0 0 1-4.500-4.500L5.500 8"/>'), pages: s('<path d="M5.500 5.500v-3h9v10h-3"/><rect x="3" y="5.500" width="8.500" height="10" rx="1"/>')
  }; })(),
  barHtml() {
    const b = (k, ic, t, x) => '<button class="ib" data-rd="' + k + '" title="' + t + '" aria-label="' + t.replace(/ \(.*$/, '') + '"' + (x || '') + '>' + ic + '</button>', I = this.IC;
    return '<div class="rdbar" role="toolbar" aria-label="Reading">' + b('back', I.back, 'All readings') + '<b class="rname"></b>' +
      '<label class="rpgs"><input class="rpg" inputmode="numeric" aria-label="Page" autocomplete="off"><span class="rpn"></span></label><span class="grow"></span>' +
      '<span class="rzs">' + b('zo', '−', 'Zoom out (pinch, or Ctrl + scroll)') + b('fit', '', 'Fit the width') + b('zi', '+', 'Zoom in (pinch, or Ctrl + scroll)') + '</span>' + b('find', I.find, 'Find in this reading (Ctrl F)') + '<span class="vsep"></span>' +
      b('highlight', I.highlight, 'Highlight', ' aria-pressed="false"') + b('ink', I.ink, 'Pen', ' aria-pressed="false"') + b('area', I.area, 'Select part of the page (or drag from an empty spot)', ' aria-pressed="false"') + '<span class="vsep"></span>' +
      b('more', '⋯', 'More', ' aria-haspopup="true"') + (this.page ? b('side', I.side, 'Put it beside my notes') : b('big', I.big, 'Open in the main area')) + (this.page ? b('close', '✕', 'Close the reading') : '') + '</div>';
  },
  renderReader() {
    const R = this.reader; if (!R) return; const host = this.page ? $('pgread') : $('rbody');
    if (!host.querySelector('.reader')) {
      host.innerHTML = this.page ? '<div class="reader ep pg"><div class="pgcol">' + this.barHtml() + '<div class="rview ep"></div></div><aside class="rcmts" aria-label="Comments"></aside></div>'
        : '<div class="reader ep">' + this.barHtml() + '<div class="rvrow"><div class="rview ep"></div><div class="rcmts" hidden></div></div></div>';
      host.querySelector('.rdbar').addEventListener('mousedown', e => { if (!e.target.closest('input')) e.preventDefault(); }); // (keeps the text you selected in the PDF)
      const inp = host.querySelector('.rpg'); inp.addEventListener('focus', () => inp.select()); inp.addEventListener('change', () => { const n = parseInt(inp.value); if (n) this.goPage(n); this.rdBar(); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); e.stopPropagation(); });
      const rd = host.querySelector('.reader'); rd.addEventListener('pointerenter', () => { this._overReader = true; }); rd.addEventListener('pointerleave', () => { this._overReader = false; });
    }
    host.querySelector('.rname').textContent = R.title; this.rdBar(); Ann.renderCmts(); this.syncEp();
  },
  toolId(R) { R = R || this.reader; if (!R || !R.reg) return null; if (R.boxOn) return 'area'; if (R.erOn) return 'erase'; try { return (R.reg.getPlugin('annotation').provides().getActiveTool() || {}).id || null; } catch (e) { return null; } },
  // the toolbar and the strip under it (colours of the tool in use) say what is so
  rdBar() {
    const R = this.reader, bar = this.rq('.rdbar'); if (!bar || !R) return; const t = this.toolId(R), n = (R.pdf && R.pdf.numPages) || R.r.pages || 0;
    const inp = bar.querySelector('.rpg'); if (document.activeElement !== inp) inp.value = R.page || 1; inp.style.width = (String(n || 1).length + 1.6) + 'ch'; bar.querySelector('.rpn').textContent = n ? '/ ' + n : '';
    let z = ''; try { z = Math.round(this.epZ(R).getState().currentZoomLevel * 100) + '%'; } catch (e) {} bar.querySelector('[data-rd="fit"]').textContent = z || '100%'; bar.classList.toggle('nodoc', !R.docId);
    for (const k of ['highlight', 'ink', 'area']) bar.querySelector('[data-rd="' + k + '"]').setAttribute('aria-pressed', String(t === k || (k === 'ink' && t === 'erase')));
    bar.style.setProperty('--ehl', this.EPC.hl[this.epColor('hl')]); bar.style.setProperty('--eink', this.EPC.ink[this.epColor('ink')]);
    const st = document.querySelector('#epLayer .rdtool'); if (!st) return; const say = { highlight: 'Highlight', underline: 'Underline', inkHighlighter: 'Marker', ink: 'Pen', erase: 'Eraser', freeText: 'Text', area: 'Drag a box' }[t]; st.hidden = !say; if (!say) { this.epCursor(R); return; }
    const b = (k, ic, l, on) => '<button class="ib" data-rd="' + k + '" title="' + l + '" aria-label="' + l + '"' + (on != null ? ' aria-pressed="' + on + '"' : '') + '>' + ic + '</button>', drawn = t !== 'area';
    const h = '<span class="rdsay">' + say + '</span>' + (drawn && t !== 'erase' ? this.colsHtml(this.epKind(t), this.epColor(this.epKind(t))) : '') + (t === 'freeText' ? this.sizeHtml(this.epFont()) : '') +
      (t === 'ink' || t === 'erase' ? b('erase', this.IC.erase, 'Eraser: drag over pen strokes', t === 'erase') : '') + (drawn ? b('undo', this.IC.undo, 'Undo') + b('redo', this.IC.redo, 'Redo') : '') + '<button class="lnk" data-rd="done">Done</button>';
    if (st._h !== h) { st._h = h; st.innerHTML = h; } this.epCursor(R);
  },
  colsHtml(kind, cur) { const pal = this.EPC[kind]; return '<span class="ecols" data-ek="' + kind + '">' + Object.keys(pal).map(c => '<button class="pcol" data-ec="' + c + '" aria-pressed="' + (c === cur) + '" title="' + cap1(c) + '" aria-label="' + cap1(c) + '" style="--c:' + pal[c] + '"></button>').join('') + '</span>'; },
  sizeHtml(v) { return '<span class="efs"><button class="ib" data-efs="-1" title="Smaller text" aria-label="Smaller text">A−</button><b class="efsv">' + Math.round(v) + '</b><button class="ib" data-efs="1" title="Bigger text" aria-label="Bigger text">A+</button></span>'; },
  rdMenu(btn) {
    const R = this.reader; if (!R) return; const cm = this.page ? lsGet('nb.pcmts') !== '0' : lsGet('nb.pcmtsP') === '1'; const nc = Ann.data ? Ann.data.box.filter(b => b.kind !== 'new' && !b.resolved).length : 0, ic = k => '<span class="mic">' + this.IC[k] + '</span>';
    openMenu(btn, [
      { html: ic('cmt') + 'Ask about this page', fn: () => this.ask({}) }, { sep: true },
      { html: ic('under') + 'Underline', fn: () => this.epTool('underline') }, { html: ic('marker') + 'Marker', fn: () => this.epTool('inkHighlighter') }, { html: ic('text') + 'Text on the page', fn: () => this.epTool('freeText') }, { sep: true },
      { html: ic('cmt') + 'Comments' + (nc ? '<small>' + nc + '</small>' : ''), on: cm, fn: () => Ann.toggleCmts(!cm) },
      { html: ic('pnum') + 'Page numbers in my notes', on: !!this.followOn(), fn: () => { lsSet('nb.follow', this.followOn() ? '0' : '1'); pageMarks(); } }, { sep: true },
      ...(H.pdfTools && H.pdfTools.ready() ? [{ html: ic('pages') + 'Edit the PDF in PDF-OS…', fn: () => H.pdfTools.open(R) }] : []),
      { html: ic('make') + 'Make typed notes…', fn: () => convertReading(R.r) },
      { html: ic('save') + 'Download with my marks', fn: () => this.download(R) }]);
  },
  async download(R) { try { const X = R.reg.getPlugin('export').provides(); const S = X.forDocument ? X.forDocument(R.docId) : X; const by = await new Promise((res, rej) => S.saveAsCopy().wait(res, rej)); const dl = await window.claude.use('downloads'); await dl.save({ filename: (R.title || 'reading') + '.pdf', data: new Blob([by], { type: 'application/pdf' }), type: 'application/pdf' }); } catch (e) { toast('Couldn’t save the PDF.'); } },
  // the viewer lives in a layer laid over the reader's spot (moving it in the page would restart it), shown only while the reading is on screen
  syncEp() {
    const L = $('epLayer'); if (!L) return; const R = this.reader;
    const v = !R ? null : this.page ? $('pgread').querySelector('.reader .rview') : this.tab === 'read' && !$('rpanel').hidden ? $('rbody').querySelector('.reader .rview') : null;
    const b = v && v.isConnected ? v.getBoundingClientRect() : null;
    if (!b || !b.width || !b.height) { L.hidden = true; PdfBub.hide(); return; }
    L.classList.toggle('pgm', !!this.page); // (over the main area it lies under the menus, over the panel when that's a sheet on a phone)
    L.hidden = false; Object.assign(L.style, { left: b.left + 'px', top: b.top + 'px', width: b.width + 'px', height: b.height + 'px' });
    this._epAt = b.left + ',' + b.top + ',' + b.width + ',' + b.height;
    // in the main area the paper column can move without changing size (comments column, notes list, panel): follow it every frame
    if (this.page && !this._epWatch) { const tick = () => { const R1 = this.reader; const v1 = this.page && R1 && $('pgread').querySelector('.reader .rview'); if (!v1 || L.hidden) { this._epWatch = 0; return; }
      const c = v1.getBoundingClientRect(); if (c.left + ',' + c.top + ',' + c.width + ',' + c.height !== this._epAt) this.syncEp(); this._epWatch = requestAnimationFrame(tick); }; this._epWatch = requestAnimationFrame(tick); }
    if (!this._epRO) { this._epRO = new ResizeObserver(() => this.syncEp()); }
    if (this._epRO._v !== v) { this._epRO.disconnect(); this._epRO.observe(v); this._epRO.observe(this.page ? $('pgread') : $('rpanel')); this._epRO._v = v; }
    if (this.page) { cancelAnimationFrame(this._pgRaf); this._pgRaf = requestAnimationFrame(() => Ann.layoutPg()); }
  },
  async mountEP(R, buf) {
    const L = $('epLayer'); if (!L) return;
    const EP = this.EP || (this.EP = await import(new URL('ep/embedpdf.js', document.baseURI).href)); const mod = EP.default || EP; if (this.reader !== R) return;
    L.innerHTML = '<div class="epbox"></div><div class="rdtool" role="toolbar" aria-label="Tool" hidden></div><div class="rdfind" role="search" hidden><input type="search" placeholder="Find in this reading" aria-label="Find in this reading" autocomplete="off" spellcheck="false"><span class="fcount" role="status"></span><button class="ib" data-rd="fprev" title="Previous (Shift Enter)" aria-label="Previous match">↑</button><button class="ib" data-rd="fnext" title="Next (Enter)" aria-label="Next match">↓</button><button class="ib" data-rd="fclose" title="Close (Esc)" aria-label="Close find">✕</button></div>';
    const abs = (p) => new URL(p, document.baseURI).href; const theme = isDarkUI() ? 'dark' : 'light';
    const host = mod.init({ type: 'container', target: L.firstChild, worker: true, wasmUrl: abs('ep/pdfium.wasm'), theme: { preference: theme }, disabledCategories: EP_OFF, tabBar: 'never', zoom: { defaultZoomLevel: 'fit-width' }, stamp: { manifests: [] } }); // (no stamps: don't fetch their list from a CDN)
    this.epLayerSetup(L); R.host = host; R.EP = EP; R.box = L.firstChild; R.box.style.opacity = 0; // (seen once it is at your page and zoom, not on the way there)
    const reg = R.reg = await host.registry; if (this.reader !== R) return;
    const on = (f) => { if (typeof f === 'function') (R.off = R.off || []).push(f); };
    const S0 = reg.getPlugin('scroll').provides(); on(S0.onLayoutReady && S0.onLayoutReady(() => { R.lay = true; }));
    // our own toolbar has the tools; the pages lie on the desk like the note's paper
    try { const st = document.createElement('style'); st.textContent = '[data-epdf-i="main-toolbar"],[data-epdf-i="annotation-toolbar"],[data-epdf-i="page-controls"],[data-epdf-i="annotation"]>.bg-bg-elevated,[data-epdf-i="selection"]>.bg-bg-elevated{display:none!important}:host{background:transparent!important}.bg-bg-app,.bg-bg-surface.flex-1.overflow-hidden{background:transparent!important}'; host.shadowRoot.appendChild(st); } catch (e) {}
    const dm = reg.getPlugin('document-manager').provides();
    const err = new Promise((_, rej) => on(dm.onDocumentError && dm.onDocumentError(e => rej(new Error((e && (e.message || (e.reason && e.reason.message))) || 'unreadable')))));
    await Promise.race([err, new Promise((res, rej) => { const t = dm.openDocumentBuffer({ buffer: buf, name: (R.title || 'reading') + '.pdf' }); if (!t || !t.wait) return res(); t.wait(o => { const k = o && o.task; k && k.wait ? k.wait(res, rej) : res(); }, rej); })]);
    if (this.reader !== R) return;
    R.docId = dm.getActiveDocumentId();
    try { const A = reg.getPlugin('annotation').provides(); for (const t of A.getTools()) A.addTool({ ...t, behavior: { ...(t.behavior || {}), ...(t.id === 'freeText' ? {} : { selectAfterCreate: false }) }, interaction: { ...(t.interaction || {}), isRotatable: false, ...(t.id === 'square' ? { isDraggable: false, isResizable: false } : {}) } }); } catch (e) {} // a new mark isn't selected (its handles got in the way of the next stroke); no rotating marks; boxes with a comment stay where you drew them (a drag inside one selects text)
    on(improveMarks(host, reg));
    try { reg.getPlugin('commands').provides().execute('mode:annotate'); } catch (e) {}
    const A = reg.getPlugin('annotation').provides();
    try { A.setToolDefaults('ink', { strokeWidth: 2 }); A.setToolDefaults('inkHighlighter', { strokeWidth: 12, opacity: 0.5 }); A.setToolDefaults('freeText', { fontSize: this.epFont() });
      for (const k of ['hl', 'ink']) { const hex = this.EPC[k][this.epColor(k)]; for (const id of (k === 'hl' ? ['highlight', 'inkHighlighter'] : ['underline', 'ink', 'freeText'])) A.setToolDefaults(id, id === 'freeText' ? { fontColor: hex } : { strokeColor: hex, color: hex }); } } catch (e) {}
    on(A.onActiveToolChange && A.onActiveToolChange(() => { if (this.reader === R) this.rdBar(); }));
    this.modes(R); this.rdBar();
    host.shadowRoot.addEventListener('input', e => { const el = e.composedPath()[0]; if (!el || !el.isContentEditable) return; clearTimeout(R.fitT); R.fitT = setTimeout(() => this.epFit(R, el), 80); }, true);
    on(A.onAnnotationEvent && A.onAnnotationEvent(ev => { if (this.reader !== R || !ev || ev.type === 'loaded') return; if (ev.type === 'create') this.noteMark(R, ev.annotation); R.dirty = true; this.scheduleSave(R); if (!ev.committed) try { this.epSyncBox(R, ev); } catch (e) { console.warn('box sync', e); } }));
    on(A.onStateChange && A.onStateChange(() => { if (this.reader === R) { clearTimeout(R.barT); R.barT = setTimeout(() => this.markSelected(R), 30); } }));
    // where the pointer last let go over the viewer (a comment opens next to it)
    host.addEventListener('pointerup', e => { Ann._pt = { x: e.clientX, y: e.clientY }; }, true);
    this.syncEp(); this.paintChips();
  },
  EPC: { hl: { yellow: '#FFE14D', green: '#7EE08A', blue: '#7CC3FF', pink: '#FF9ECF', purple: '#C6A2FF' }, ink: { black: '#1d2430', red: '#c8322b', blue: '#2563c9', green: '#1f8a4c', purple: '#7c3aed' } },
  epKind(t) { return t === 'highlight' || t === 'inkHighlighter' ? 'hl' : 'ink'; },
  epMarkKind(o) { return o.type === 9 || (o.type === 15 && o.intent === 'InkHighlight') ? 'hl' : 'ink'; }, // highlight / marker vs pen, underline, text
  epSelMarks(R) { try { return (this.epAnn(R).getSelectedAnnotations() || []).map(a => a.object).filter(o => o.type !== 5); } catch (e) { return []; } }, // (not the boxes that carry a comment)
  epColor(kind) { const v = lsGet('nb.ec.' + kind); return v && this.EPC[kind][v] ? v : (kind === 'hl' ? 'yellow' : 'red'); },
  epTool(id) { // (null: back to the pointer)
    const R = this.reader; if (!R || !R.reg) return; const A = R.reg.getPlugin('annotation').provides(), cur = this.toolId(R); this.modeOff(R); PdfBub.hide();
    try { A.setActiveTool(cur === id || (id === 'ink' && cur === 'erase') ? null : id); } catch (e) {} this.rdBar();
  },
  // a colour: for the tool and the ones like it, and for the marks you have selected
  epPick(kind, c) {
    const R = this.reader; if (!R || !R.reg) return; const hex = this.EPC[kind][c]; if (!hex) return; lsSet('nb.ec.' + kind, c);
    const A = R.reg.getPlugin('annotation').provides(); for (const id of kind === 'hl' ? ['highlight', 'inkHighlighter'] : ['underline', 'ink', 'freeText']) try { A.setToolDefaults(id, id === 'freeText' ? { fontColor: hex } : { strokeColor: hex, color: hex }); } catch (e) {}
    if (!this.toolId(R)) try { const S = this.epAnn(R); for (const o of this.epSelMarks(R)) if (this.epMarkKind(o) === kind) S.updateAnnotation(o.pageIndex, o.id, o.type === 3 ? { fontColor: hex } : { strokeColor: hex, color: hex }); } catch (e) {}
    this.rdBar();
  },
  epFont() { return +(lsGet('nb.efs') || 14) || 14; },
  // A− / A+: the selected text box (its box grows / shrinks with the text), and the size of the next ones
  epFontStep(d) {
    const R = this.reader; if (!R || !R.reg) return; const A = R.reg.getPlugin('annotation').provides(); const S = this.epAnn(R);
    const boxes = this.epSelMarks(R).filter(o => o.type === 3); const base = boxes.length ? boxes[0].fontSize : this.epFont();
    const steps = [6, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 60, 72]; let i = 0; steps.forEach((v, k) => { if (Math.abs(v - base) < Math.abs(steps[i] - base)) i = k; });
    const nv = steps[Math.max(0, Math.min(steps.length - 1, i + d))];
    lsSet('nb.efs', nv); try { A.setToolDefaults('freeText', { fontSize: nv }); } catch (e) {}
    for (const o of boxes) { const k = nv / (o.fontSize || nv); const sz = this.epPageSize(R, o.pageIndex) || { width: 1e4 };
      try { S.updateAnnotation(o.pageIndex, o.id, { fontSize: nv, rect: { origin: o.rect.origin, size: { width: Math.min(sz.width - o.rect.origin.x, o.rect.size.width * k), height: o.rect.size.height * k } } }); } catch (e) {} }
    this.rdBar();
  },
  // a text box grows to fit what you type (wider first, up to the page's edge, then taller) instead of hiding the text
  epFit(R, el) {
    try {
      const o = this.epSelMarks(R).find(x => x.type === 3); if (!o || !el) return; const z = (() => { try { const Z = R.reg.getPlugin('zoom').provides(); return (Z.forDocument ? Z.forDocument(R.docId) : Z).getState().currentZoomLevel || 1; } catch (e) { return 1; } })();
      const cs = getComputedStyle(el); const m = this._meas || (this._meas = Object.assign(document.createElement('div'), { className: 'epmeas' })); if (!m.isConnected) document.body.appendChild(m);
      Object.assign(m.style, { fontFamily: cs.fontFamily, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontStyle: cs.fontStyle, letterSpacing: cs.letterSpacing, lineHeight: cs.lineHeight, padding: cs.padding, boxSizing: 'border-box', whiteSpace: 'pre', width: 'auto' });
      const txt = (el.innerText || '').replace(/\n$/, '') || ' '; m.textContent = txt;
      const sz = this.epPageSize(R, o.pageIndex) || { width: 1e4, height: 1e4 }; const maxW = (sz.width - o.rect.origin.x) * z - 1;
      const wPx = Math.min(maxW, Math.max(o.rect.size.width * z, m.offsetWidth + 6));
      m.style.whiteSpace = 'pre-wrap'; m.style.width = wPx + 'px'; const hPx = m.offsetHeight + 6;
      const W = wPx / z, H = Math.max(hPx / z, (o.fontSize || 14) * 1.3);
      if (Math.abs(W - o.rect.size.width) > 0.5 || Math.abs(H - o.rect.size.height) > 0.5) this.epAnn(R).updateAnnotation(o.pageIndex, o.id, { rect: { origin: o.rect.origin, size: { width: W, height: H } } });
    } catch (e) {}
  },
  epZoom(dir) {
    const R = this.reader; if (!R || !R.reg) return; try { const Z = this.epZ(R); if (!dir) Z.requestZoom('fit-width'); else dir > 0 ? Z.zoomIn() : Z.zoomOut(); } catch (e) {} this.keepZoom(R);
  },
  keepZoom(R) { clearTimeout(R.zt); R.zt = setTimeout(() => { if (this.reader !== R) return; try { const z = this.epZ(R).getState().zoomLevel; this.setView(R, { [this.page ? 'zm' : 'z']: typeof z === 'number' ? +z.toFixed(3) : 'fit-width' }); } catch (e) {} }, 400); },
  epScroll(R) { R = R || this.reader; const S = R.reg.getPlugin('scroll').provides(); return S.forDocument ? S.forDocument(R.docId) : S; },
  epAnn(R) { R = R || this.reader; return R.reg.getPlugin('annotation').provides().forDocument(R.docId); },
  epPageSize(R, i) { try { const d = R.reg.getPlugin('document-manager').provides().getActiveDocument(); const p = d && d.pages && d.pages[i]; return p ? p.size : null; } catch (e) { return null; } },
  // ---- two pointer modes of our own on top of EmbedPDF's: dragging out part of the page, and the eraser (pen strokes and marker)
  modes(R) {
    const IM = R.reg.getPlugin('interaction-manager').provides(), cl = (v, m) => Math.max(0, Math.min(m, v));
    try { IM.registerMode({ id: 'nbBox', scope: 'page', exclusive: true, cursor: 'crosshair' }); IM.registerMode({ id: 'nbErase', scope: 'page', exclusive: true, cursor: 'crosshair' }); } catch (e) {}
    const live = document.createElement('div'); live.className = 'boxlive'; live.hidden = true; $('epLayer').insertBefore(live, $('epLayer').children[1] || null); R.live = live;
    const pages = this.epDoc(R).pages || []; const reg = i => { // (handlers for a page are registered when it's first needed: a book has hundreds)
      if (R.mp.has(i)) return; R.mp.add(i); const sz = pages[i].size; let a = null, r = null, er = false;
      const hold = (ev, on) => { try { ev && ev[on ? 'setPointerCapture' : 'releasePointerCapture'](); } catch (x) {} };
      IM.registerHandlers({ documentId: R.docId, modeId: 'nbBox', pageIndex: i, handlers: {
        onPointerDown: (p, ev) => { a = { x: cl(p.x, sz.width), y: cl(p.y, sz.height) }; r = null; hold(ev, 1); }, onPointerCancel: () => { a = r = null; live.hidden = true; },
        onPointerMove: p => { if (!a) return; const x = cl(p.x, sz.width), y = cl(p.y, sz.height); r = { origin: { x: Math.min(a.x, x), y: Math.min(a.y, y) }, size: { width: Math.abs(x - a.x), height: Math.abs(y - a.y) } }; this.drawLive(R, i, r); },
        onPointerUp: (p, ev) => { hold(ev, 0); const rr = r; a = r = null; if (rr) { this.modeOff(R); this.rdBar(); this.areaMade(R, i, rr); } } } });
      const rub = p => { const S = this.epAnn(R); for (const t of S.getAnnotations({ pageIndex: i })) { const o = t.object || t; if (o.type !== 15) continue; const w = (o.strokeWidth || 2) / 2 + 5; if (p.x < o.rect.origin.x - w || p.y < o.rect.origin.y - w || p.x > o.rect.origin.x + o.rect.size.width + w || p.y > o.rect.origin.y + o.rect.size.height + w) continue;
        if ((o.inkList || []).some(k => k.points.some((q, n) => { const s = k.points[n - 1] || q, dx = q.x - s.x, dy = q.y - s.y, L = dx * dx + dy * dy, f = L ? cl(((p.x - s.x) * dx + (p.y - s.y) * dy) / L, 1) : 0; return Math.hypot(p.x - s.x - f * dx, p.y - s.y - f * dy) < w; }))) S.deleteAnnotation(i, o.id); } };
      IM.registerHandlers({ documentId: R.docId, modeId: 'nbErase', pageIndex: i, handlers: { onPointerDown: (p, ev) => { er = true; hold(ev, 1); rub(p); }, onPointerMove: p => { if (er) rub(p); }, onPointerUp: (p, ev) => { er = false; hold(ev, 0); }, onPointerCancel: () => { er = false; } } });
    };
    R.mp = new Set(); R.modeReg = () => { let v = []; try { v = this.epScroll(R).getMetrics().visiblePages || []; } catch (e) {} for (const p of v) for (const q of [p - 2, p - 1, p]) if (pages[q]) reg(q); };
    const S = this.epScroll(R); const f = S.onScroll && S.onScroll(() => { if (R.boxOn || R.erOn) R.modeReg(); }); if (typeof f === 'function') (R.off = R.off || []).push(f); (R.off = R.off || []).push(() => live.remove());
  },
  modeOn(R, k) {
    const was = k === 'nbBox' ? R.boxOn : R.erOn; this.modeOff(R); PdfBub.hide(); try { R.reg.getPlugin('annotation').provides().setActiveTool(was && k === 'nbErase' ? 'ink' : null); } catch (e) {}
    if (!was) { R.modeReg(); try { R.reg.getPlugin('interaction-manager').provides().forDocument(R.docId).activate(k); if (k === 'nbBox') R.boxOn = true; else R.erOn = true; } catch (e) {} } this.rdBar();
  },
  modeOff(R) { if (!R || !(R.boxOn || R.erOn)) return; R.boxOn = R.erOn = false; try { R.reg.getPlugin('interaction-manager').provides().forDocument(R.docId).activateDefaultMode(); } catch (e) {} },
  drawLive(R, i, rc) { const l = R.live, r = this.epScreenRect(R, i, rc); if (!l) return; if (!r) { l.hidden = true; return; } const L = $('epLayer').getBoundingClientRect(); l.hidden = false; Object.assign(l.style, { left: r.left - L.left + 'px', top: r.top - L.top + 'px', width: r.width + 'px', height: r.height + 'px' }); },
  // ---- part of a page you dragged out: ask about it, put it in the notes as a picture, or comment on it
  areaMade(R, i, rc) { if (rc.size.width < 14 || rc.size.height < 10) { R.live.hidden = true; return; } try { this.epAnn(R).deselectAnnotation(); } catch (e) {} const sz = this.epPageSize(R, i) || { width: 612 }, W = sz.width;
    PdfBub.area(R, { i, rc, p: i + 1, r: [rc.origin.x / W, rc.origin.y / W, rc.size.width / W, rc.size.height / W].map(v => +v.toFixed(5)) }); },
  // a mark was clicked: its comment if it has one, otherwise the little bar (colour, quote, comment, delete)
  markSelected(R) {
    if (this.reader !== R) return; let sel = []; try { sel = (this.epAnn(R).getSelectedAnnotations() || []).map(a => a.object); } catch (e) {}
    const o = sel.length === 1 ? sel[0] : null, key = o ? o.id : ''; const same = key === R._boxSel; R._boxSel = key;
    if (!sel.length || this.toolId(R)) { if (PdfBub.kind === 'mark') PdfBub.hide(); return; }
    const b = o && this.boxFor(R, o); if (b) { if (!same) setTimeout(() => { if (R._boxSel === key) Ann.showPop(b.id); }, 0); return; }
    PdfBub.mark(R, sel);
  },
  boxFor(R, o) {
    const D = Ann.data; if (!D || !o) return null; let b = D.box.find(x => x.aid === o.id); if (b) return b;
    const sz = this.epPageSize(R, o.pageIndex); const W = sz ? sz.width : 612; const r = o.rect; if (!r) return null; // (after reopening, marks may get new ids: match by place)
    b = D.box.find(x => x.p === o.pageIndex + 1 && Math.abs(x.r[0] * W - r.origin.x) < 3 && Math.abs(x.r[1] * W - r.origin.y) < 3 && Math.abs(x.r[2] * W - r.size.width) < 4);
    if (b) { b.aid = o.id; Ann.save(); } return b || null;
  },
  boxDelete(b) { const R = this.reader; if (!R || !R.reg || !b) return; try { const A = this.epAnn(R); const o = (A.getAnnotationById ? A.getAnnotationById(b.aid) : null); A.deleteAnnotation(b.p - 1, b.aid); for (const x of b.also || []) A.deleteAnnotation(x.page, x.id); } catch (e) {} },
  boxLabel(b) { const R = this.reader; if (!R || !R.reg || !b || !b.aid) return; try { this.epAnn(R).updateAnnotation(b.p - 1, b.aid, { contents: (b.kind === 'ask' ? '✦ ' : '') + (b.text || b.q || '') }); } catch (e) {} },
  async epCrop(p, r) { // a picture of part of a page, from EmbedPDF
    const R = this.reader; const sz = this.epPageSize(R, p - 1); const W = sz ? sz.width : 612;
    const rect = { origin: { x: r[0] * W, y: r[1] * W }, size: { width: r[2] * W, height: r[3] * W } };
    const Rn = R.reg.getPlugin('render').provides(); const S = Rn.forDocument ? Rn.forDocument(R.docId) : Rn;
    return await new Promise((res, rej) => S.renderPageRect({ pageIndex: p - 1, rect, options: { imageType: 'image/png', scaleFactor: Math.min(3, Math.max(1.5, 900 / Math.max(1, rect.size.width))), withAnnotations: false } }).wait(res, rej));
  },
  // ---- saving your marks into the PDF (a new copy in the notebook's files; the original is never changed). A big PDF is written less often.
  scheduleSave(R) { clearTimeout(R.st); R.st = setTimeout(() => this.saveMarks(R), 800 + Math.min(20000, (R.bytes || 0) / 2500)); },
  epTyping(R) { try { const a = R.host && R.host.shadowRoot && R.host.shadowRoot.activeElement; return !!(a && a.isContentEditable); } catch (e) { return false; } },
  // flush: you're leaving (closing the reading, hiding the tab): the text box you're typing in is finished first, so its words are saved
  async saveMarks(R, flush) {
    clearTimeout(R.st); if (R.saving) { R.again = true; if (!flush) return R.saving; try { await R.saving; } catch (e) {} clearTimeout(R.st); if (R.saving) return R.saving; }
    if (!R.reg || !R.dirty) return;
    if (!Store.assets) { if (!R.warned) { R.warned = true; toast('Your marks on this PDF are kept only until you close it here (saving needs the saved version of this page).'); } return; }
    if (this.epTyping(R)) { if (!flush) { R.st = setTimeout(() => this.saveMarks(R), 1500); return; } // (not while you type in a text box)
      try { R.host.shadowRoot.activeElement.blur(); } catch (e) {} await new Promise(r => setTimeout(r, 30)); }
    R.dirty = false; setSave('busy');
    const rd = R.r, ck = R.ckey;
    R.saving = (async () => {
      try {
        try { const A = this.epAnn(R); if (A.commit) await new Promise(res => { const t = A.commit(); t && t.wait ? t.wait(res, res) : res(); }); } catch (e) {}
        const X = R.reg.getPlugin('export').provides(); const S = X.forDocument ? X.forDocument(R.docId) : X;
        const bytes = await new Promise((res, rej) => S.saveAsCopy().wait(res, rej));
        await this.uploadMarks(rd, ck, bytes);
      } catch (e) { console.warn('marks', e); R.dirty = true; setSave('warn', 'Couldn’t save your marks on the PDF'); }
      finally { R.saving = null; if (R.again || R.dirty) { R.again = false; if (R.dirty && this.reader === R) this.scheduleSave(R); } }
    })();
    return R.saving;
  },
  // the PDF with your marks goes to the page's files; if that fails it's kept here and tried again (newest copy per reading)
  async uploadMarks(rd, ck, bytes, n) {
    const P = this._pendMarks || (this._pendMarks = new Map());
    try {
      const up = await Store.assets.upload(new Blob([bytes], { type: 'application/pdf' }), { type: 'application/pdf' });
      const q = P.get(rd.id); if (q && q.bytes !== bytes) { this.dropAsset(up.id); return; } P.delete(rd.id); // (a newer copy is waiting: that one wins, and this copy is never used)
      const old = rd.ann;
      rd.ann = up.id; rd.annAt = now(); this.marksRef(rd, ck); if (n) toast('Your marks on “' + (rd.title || 'the PDF') + '” are saved');
      if (old && old !== up.id) this.dropOldMarks(ck, old, up.id);
    } catch (e) {
      const q = P.get(rd.id); if (q && q.bytes !== bytes && n == null) return; // (superseded)
      P.set(rd.id, { rd, ck, bytes }); n = (n || 0) + 1;
      if (n === 1) toast('Couldn’t save your marks on the PDF — trying again…'); setSave('warn', 'Your marks on the PDF aren’t saved yet');
      clearTimeout(rd._rt); rd._rt = setTimeout(() => { const w = P.get(rd.id); if (w) this.uploadMarks(w.rd, w.ck, w.bytes, n); }, Math.min(60000, 2000 * 2 ** Math.min(n, 5)));
    }
  },
  // each save of your marks uploads a new copy of the PDF: once the course list on the server points at the new copy and
  // nothing points at the old one, the old copy is deleted (Nov 24: 268 old copies had filled the notebook's file storage).
  // If the save hasn't landed yet, it checks again a little later; when in doubt the old copy is kept, which is harmless.
  async dropOldMarks(ck, oldId, newId, tries) {
    if (Store.mode !== 'db' || !Store.assets || typeof Store.assets.delete !== 'function') return;
    tries = tries || 0;
    try {
      await new Promise(r => setTimeout(r, 1500));
      for (let i = 0; i < 20 && Store.pending['course:' + ck]; i++) await new Promise(r => setTimeout(r, 1000));
      await (Store.chains['course:' + ck] || Promise.resolve());
      const d = await Store.db.doc('courses/' + ck).get(); if (!d.exists) return;
      const L = plainData(d).readings || [];
      if (L.some(r => r && (r.ann === oldId || r.asset === oldId))) { if (tries < 3) setTimeout(() => this.dropOldMarks(ck, oldId, newId, tries + 1), 10000); return; } // still in use
      if (!L.some(r => r && r.ann === newId)) { if (tries < 3) setTimeout(() => this.dropOldMarks(ck, oldId, newId, tries + 1), 10000); return; } // the new copy isn't recorded yet
      await this.dropAsset(oldId);
    } catch (e) {}
  },
  async dropAsset(id) {
    if (Store.mode !== 'db' || !id || !Store.assets || typeof Store.assets.delete !== 'function') return;
    try { await Store.assets.delete(id); } catch (e) {} // not allowed / already gone: nothing to do
  },
  // the reading's saved copy, in its own course's list (you may have switched course meanwhile)
  marksRef(rd, ck) {
    if (this.slug(this.curCourse()) === ck && this.readings) { const x = this.readings.find(y => y.id === rd.id); if (x && x !== rd) { x.ann = rd.ann; x.annAt = rd.annAt; } if (x) { this.saveReadings(); return; } }
    (async () => { try {
      if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + ck).get(); if (!d.exists) return; const v = plainData(d); const L = v.readings || []; const x = L.find(y => y.id === rd.id); if (!x) return; x.ann = rd.ann; x.annAt = rd.annAt; Store.write('course:' + ck, () => Store.db.doc('courses/' + ck).set(Object.assign({}, v, { readings: L, updated: now() }))); SideReads.set(ck, L); }
      else { const L = JSON.parse(lsGet('nb.read.' + ck) || '[]'); const x = L.find(y => y.id === rd.id); if (!x) return; x.ann = rd.ann; x.annAt = rd.annAt; lsSet('nb.read.' + ck, JSON.stringify(L)); SideReads.set(ck, L); setSave('ok'); }
    } catch (e) {} })();
  },
  // leaving the page / hiding the tab: save the marks now (best effort)
  saveNow() { try { Ann.flush(); } catch (e) {} const R = this.reader; if (R && (R.dirty || R.st)) try { this.saveMarks(R, true); } catch (e) {} },
  // the viewer's layer: the pointer over it counts as over the reading (⌘Z / ⌘F / Delete go to the PDF), leaving it saves the marks,
  // and one notch of Ctrl + scroll zooms a step (EmbedPDF's own wheel zoom doubled the size per notch of a mouse wheel)
  epLayerSetup(L) {
    if (L._nbSet) return; L._nbSet = true;
    L.addEventListener('pointerenter', () => { this._overReader = true; });
    for (const t of ['wheel', 'touchmove', 'pointerdown', 'keydown']) L.addEventListener(t, () => { if (this.reader) this.reader.asked = 0; }, { capture: true, passive: true }); // (you're moving through it yourself)
    L.addEventListener('pointerleave', () => { this._overReader = false; const R = this.reader; if (R && R.dirty) this.saveMarks(R); });
    L.addEventListener('wheel', e => {
      if (!(e.ctrlKey || e.metaKey) || !e.isTrusted) return;
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1; const d = Math.max(-20, Math.min(20, e.deltaY * k)); if (e.deltaMode === 0 && d === e.deltaY) return;
      e.preventDefault(); e.stopPropagation(); const t = e.composedPath()[0];
      try { t.dispatchEvent(new WheelEvent('wheel', { deltaY: d, deltaX: 0, deltaMode: 0, ctrlKey: e.ctrlKey, metaKey: e.metaKey, clientX: e.clientX, clientY: e.clientY, screenX: e.screenX, screenY: e.screenY, bubbles: true, cancelable: true, composed: true })); } catch (x) {}
    }, { capture: true, passive: false });
  },
  // the pointer for each tool (no crosshairs): Pen a dot in its colour, Marker a see-through nib, Text an I-beam, ▭ Box a small ring
  epCurCss() {
    const ink = this.EPC.ink[this.epColor('ink')], hl = this.EPC.hl[this.epColor('hl')], f = typeof INK_CUR !== 'undefined' ? INK_CUR.svg : null; if (!f) return '';
    const pen = f(9, 9, '<circle cx="4.5" cy="4.5" r="2.4" fill="' + ink + '" stroke="#fff" stroke-opacity=".8" stroke-width=".8"/>') + ', auto';
    const mk = f(11, 21, '<rect x="2.5" y="2" width="6" height="17" rx="1.5" fill="' + hl + '" fill-opacity=".6" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>') + ', auto';
    const ring = this.EP_RING;
    const sel = t => ':host([data-nbtool="' + t + '"]) [style*="crosshair"]';
    return sel('ink') + '{cursor:' + pen + '!important}' + sel('inkHighlighter') + '{cursor:' + mk + '!important}' + sel('freeText') + '{cursor:text!important}' + sel('nbBox') + '{cursor:crosshair!important}' + sel('nbErase') + '{cursor:' + ring + '!important}';
  },
  EP_RING: 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="11" height="11"><circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="#7c3aed" stroke-width="1.2"/></svg>') + '") 5 5, auto',
  hist(k) { const R = this.reader; if (!R || !R.reg) return; try { R.reg.getPlugin('commands').provides().execute('history:' + k); } catch (e) {} },
  epCursor(R) {
    if (!R || !R.host || !R.host.shadowRoot) return; const t = { area: 'nbBox', erase: 'nbErase' }[this.toolId(R)] || this.toolId(R); if (t) R.host.setAttribute('data-nbtool', t); else R.host.removeAttribute('data-nbtool');
    const st = R.host.shadowRoot.querySelector('style[data-nbcur]') || (() => { const x = document.createElement('style'); x.dataset.nbcur = '1'; R.host.shadowRoot.appendChild(x); return x; })();
    const css = this.epCurCss(); if (st.textContent !== css) st.textContent = css;
  },
  // PDF comments follow their marks: a mark deleted on the page (Delete key, ⌘Z) takes its comment with it (Undo / ⌘Z brings both back),
  // and a ▭ box keeps its place
  epSyncBox(R, ev) {
    const o = ev.annotation; const D = Ann.data; if (!o || !D || Ann.rid !== R.r.id) return;
    const G = Ann._gone || (Ann._gone = new Map());
    if (ev.type === 'delete') {
      const g0 = G.get(o.id); if (g0 && !g0.obj) { g0.obj = o; return; } // (deleted from its card: keep the mark too)
      const b = D.box.find(x => x.aid === o.id) || ((o.type === 5 || o.type === 9) ? this.boxFor(R, o) : null); if (!b || (o.type === 9) !== !!b.sel) return;
      if (b.aid !== o.id) b.aid = o.id; D.box.splice(D.box.indexOf(b), 1); const g = Ann.gone(b); g.obj = o;
      if (state.editingCmt === b.id) state.editingCmt = null; Ann.closePop(); Ann.save(); Ann.renderCmts();
      if (b.text || (b.replies || []).length) toast('Comment deleted', 'Undo', () => Ann.restoreGone(g));
    } else if (ev.type === 'create') { const g = G.get(o.id); if (g && g.rid === R.r.id) Ann.restoreGone(g); }
    else if (ev.type === 'update' && o.type === 5) { const b = D.box.find(x => x.aid === o.id); const r = o.rect; const sz = this.epPageSize(R, o.pageIndex); const W = sz ? sz.width : 612;
      if (b && r) { const nr = [r.origin.x / W, r.origin.y / W, r.size.width / W, r.size.height / W].map(v => +v.toFixed(5)); if (nr.some((v, i) => Math.abs(v - b.r[i]) > 1e-4)) { b.r = nr; Ann.save(); } } }
  },
  // the colours / dark mode changed: the viewer follows
  epTheme() { const R = this.reader; if (R && R.host && typeof R.host.setTheme === 'function') try { R.host.setTheme(isDarkUI() ? 'dark' : 'light'); } catch (e) {} },
  // the selected text in the PDF (and its page). Words broken over two lines are put back together
  async epSelection(R) {
    R = R || this.reader; if (!R || !R.reg) return null; const S0 = R.reg.getPlugin('selection').provides(); const S = S0.forDocument ? S0.forDocument(R.docId) : S0;
    let t = ''; try { t = await new Promise(res => { const k = S.getSelectedText(); k && k.wait ? k.wait(a => res((a || []).join('\n')), () => res('')) : res(''); }); } catch (e) {}
    t = pdfWords(t); if (!t) return null;
    let p = R.page, p2 = 0, f = []; try { f = S.getFormattedSelection() || []; if (f[0]) { p = f[0].pageIndex + 1; p2 = f[f.length - 1].pageIndex + 1; } } catch (e) {}
    return { t, p, p2: p2 > p ? p2 : 0, f }; // (p2: the last page, when it runs onto the next ones)
  },
  clearSelText(R) { try { const P = R.reg.getPlugin('selection').provides(); (P.forDocument ? P.forDocument(R.docId) : P).clear(); } catch (e) {} },
  // (one mark on each page it runs over; o: more to keep with the mark)
  highlightSel(R, s, o) {
    const out = []; if (!s || !s.f.length) return out; const A = R.reg.getPlugin('annotation').provides(), hex = this.EPC.hl[this.epColor('hl')], d = (A.getTool('highlight') || {}).defaults || {};
    for (const f of s.f) try { const id = crypto.randomUUID(); this.epAnn(R).createAnnotation(f.pageIndex, Object.assign({}, d, { type: R.EP.PdfAnnotationSubtype.HIGHLIGHT, id, pageIndex: f.pageIndex, rect: f.rect, segmentRects: f.segmentRects, strokeColor: hex, color: hex, created: new Date(), custom: Object.assign({ text: s.t }, o) })); out.push({ page: f.pageIndex, id }); } catch (e) { console.warn('highlight', e); }
    this.clearSelText(R); return out;
  },
  goPage(p) { const R = this.reader; if (!R) return; const n = (R.pdf && R.pdf.numPages) || 1e6; p = Math.max(1, Math.min(n, p | 0)); if (!R.pgOk) { R.page = p; R.y = 0; if (R.docId) this.placeView(R); return; }
    R.asked = p; try { this.epScroll(R).scrollToPage({ pageNumber: p, pageCoordinates: { x: 0, y: 0 }, alignX: 0, alignY: 0, behavior: Math.abs(p - R.page) > 3 ? 'instant' : 'smooth' }); } catch (e) {} },
  // (asked for the text of a page that has none, PDFium's wrapper gives back whatever was in memory)
  hasText(R, i) { return new Promise(res => { try { const d = this.epDoc(R); R.reg.getEngine().getPageGeometry(d, d.pages[i]).wait(g => res(!!(g && g.runs && g.runs.some(r => r.glyphs && r.glyphs.length))), () => res(true)); } catch (e) { res(true); } }); },
  // the words of a page (PDFium reads them; nothing else needs to hold the PDF)
  async pageText(i) {
    const R = this.reader; if (!R || !R.reg) return { i, raw: '' }; if (R.txt[i]) return R.txt[i];
    const raw = await new Promise(res => { try { R.reg.getEngine().extractText(this.epDoc(R), [i]).wait(t => res(String(t || '')), () => res('')); } catch (e) { res(''); } });
    if (raw && raw.length < 80 && !(await this.hasText(R, i))) return (R.txt[i] = { i, raw: '' });
    return (R.txt[i] = { i, raw: raw.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ') });
  },
  // ---- find
  srch(R) { const S = R.reg.getPlugin('search').provides(); return S.forDocument ? S.forDocument(R.docId) : S; },
  openFind() {
    const R = this.reader, f = document.querySelector('#epLayer .rdfind'); if (!R || !R.reg || !f) return; const inp = f.querySelector('input'); f.hidden = false; inp.focus(); inp.select(); if (f._on) { if (inp.value) this.find(inp.value); return; } f._on = true;
    let t = 0; inp.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => this.find(inp.value), 200); });
    inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); if (R._fq !== inp.value.trim()) this.find(inp.value); else this.stepHit(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); this.closeFind(); } else if (isFindKey(e)) { e.preventDefault(); inp.select(); } });
  },
  closeFind() { const R = this.reader, f = document.querySelector('#epLayer .rdfind'); if (f) f.hidden = true; if (R && R.reg) { R._fq = ''; try { this.srch(R).stopSearch(); } catch (e) {} } },
  async find(q) {
    const R = this.reader, c = document.querySelector('#epLayer .rdfind .fcount'); if (!R) return; q = q.trim(); R._fq = q; R.hits = []; R.hit = -1; const S = this.srch(R); if (!q) { c.textContent = ''; try { S.stopSearch(); } catch (e) {} return; }
    S.startSearch(); try { S.setShowAllResults(true); } catch (e) {}
    const r = await new Promise(res => S.searchAllPages(q).wait(res, () => res(null))); if (this.reader !== R || R._fq !== q) return;
    R.hits = (r && r.results) || []; if (!R.hits.length) { c.textContent = R.scan ? 'No text to search: scanned' : 'Not found'; return; }
    let k = R.hits.findIndex(h => h.pageIndex + 1 >= R.page); this.goHit(k < 0 ? 0 : k);
  },
  stepHit(d) { const n = this.reader && this.reader.hits && this.reader.hits.length; if (n) this.goHit((this.reader.hit + d + n) % n); },
  goHit(k) {
    const R = this.reader, h = R.hits[k]; R.hit = k; R.asked = h.pageIndex + 1; document.querySelector('#epLayer .rdfind .fcount').textContent = (k + 1) + ' of ' + R.hits.length; try { this.srch(R).goToResult(k); } catch (e) {}
    const o = h.rects[0].origin; try { this.epScroll(R).scrollToPage({ pageNumber: h.pageIndex + 1, pageCoordinates: { x: o.x, y: o.y }, alignX: 50, alignY: 35, behavior: 'instant' }); } catch (e) {}
  },
  // ---- from the page to the notes, and to Claude
  // where it goes: the block you're in, else the one you were last in, else the end; an empty line there is used up
  toNotes(R, type, x, p) {
    if (!state.docId) return null; if (isInkDoc()) { toast('This is a handwritten note. Open a typed note to put it in.'); return null; } if (this.page) this.setPage(false);
    const at = [state.editing, selIds().pop(), lastBlk.d === state.docId && lastBlk.id].find(i => i && state.blocks.has(i)) || state.order[state.order.length - 1] || null; if (state.editing) stopEdit();
    const a = state.blocks.get(at), empty = a && a.type === 'p' && !String(a.text || '').trim() && !(a.comments || []).length;
    const id = insertBlocksAfter(at, [Object.assign({ type, pg: { r: R.r.id, p, q: 1 } }, x, state.asideMode ? { aside: { t: now() } } : {})], 'added to your notes')[0];
    if (empty) { const b = state.blocks.get(id), i = state.order.indexOf(at); b.pos = i > 0 ? (state.blocks.get(state.order[i - 1]).pos + a.pos) / 2 : a.pos - 1024; Store.saveBlock(state.docId, b, 0); sortOrder(); renderAll(); } // (the empty line stays under it, ready for your own words)
    else lastBlk.id = id;
    lastBlk.d = state.docId; const nm = state.docs.get(state.docId) || {}, far = R.course != null && (nm.course || '') !== (R.course === 'No course' ? '' : R.course || ''); const el = $('b-' + id); if (el) { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    toast(far ? 'Added to “' + (nm.title || 'Untitled') + '”' + (nm.course ? ' (' + nm.course + ')' : '') : 'In your notes', 'Undo', undo); return id;
  },
  src(R, p, p2) { return R.title + (p2 ? ', pp. ' + p + '–' + p2 : ', p. ' + p); },
  quote(R, t, p, p2) { return this.toNotes(R, 'box', { kind: 'read', title: plainSrc(this.src(R, p, p2)), text: plainSrc(t) }, p); },
  // a passage you quoted keeps where it went (custom.note on its highlight): the place in the notes, or null once it was deleted there
  noteOf(o) { const n = o.custom && o.custom.note, d = n && state.docs.get(n.d); return !d || d.trashed || (n.d === state.docId && state.loadedDoc && !state.blocks.has(n.b)) ? null : n; },
  async openQuote(n) {
    if (this.page) this.setPage(false); if (n.d !== state.docId) openDoc(n.d);
    for (let i = 0; i < 100 && !(state.docId === n.d && state.loadedDoc); i++) await new Promise(r => setTimeout(r, 50));
    if (state.docId !== n.d) return; if (state.blocks.has(n.b)) jumpTo(n.b); else toast('That quote is no longer in your notes');
  },
  async areaToNotes(R, a) {
    try { const blob = await this.epCrop(a.p, a.r); const img = await storeImage(blob); this.toNotes(R, 'image', { img: Object.assign({ w: Math.max(35, Math.min(100, Math.round(a.r[2] * 100))), cap: plainSrc(this.src(R, a.p)) }, img) }, a.p); } catch (e) { console.warn(e); toast('Couldn’t copy that part of the page.'); }
  },
  // Ask about words you selected (sel), a highlight (mark), a part of a page (area) or the page: a comment there, with its own conversation
  ask(o) { const R = this.reader; if (R && R.reg) Ann.ask(R, o || {}); },
  followOn() { return lsGet('nb.follow') !== '0'; },
  // the page you're looking at while you write (only while the reading is on screen beside the note)
  herePg() { const R = this.reader; return R && R.docId && !this.page && this.tab === 'read' && this.followOn() ? { r: R.r.id, p: R.page } : null; }
};
// text of a PDF as running words: hyphens at line ends and line breaks go
function pdfWords(t) { return String(t || '').replace(/[\u00ad\ufffe\u0002]\s*/g, '').replace(/(\p{Ll})-\s*[\r\n]+\s*(?=\p{Ll})/gu, '$1').replace(/\s+/g, ' ').trim(); }
// words from outside put in a note as they are: a dollar sign there doesn't start math
function plainSrc(t) { return String(t || '').replace(/\$/g, '\\$'); }
// a picture as a PDF page (letter width)
async function picPage(file) {
  const bmp = await createImageBitmap(file), k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height); const jpg = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88))).arrayBuffer());
  const W = 612, H = 612 * c.height / c.width; return { W, H, w: W, h: H, x: 0, y: 0, iw: c.width, ih: c.height, jpg };
}
const isFindKey = e => (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.key || '').toLowerCase() === 'f';
// ---- the page beside the note: what you write while a reading is open remembers its page (b.pg = { r: reading, p: page }); a quiet "p. 12"
// in the margin leads back to it, shown where the page changes and on everything taken from the reading (q)
const lastBlk = { d: null, id: null };
$('blocks').addEventListener('focusin', e => { const b = e.target.closest('.blk'); if (b) { lastBlk.d = state.docId; lastBlk.id = b.dataset.id; } });
$('blocks').addEventListener('input', () => { const b = state.editing && state.blocks.get(state.editing); if (!b || b.pg || String(b.text || '').trim()) return; const pg = Panel.herePg(); if (pg) { b.pg = pg; setTimeout(pageMarks, 0); } }, true);
function pageMarks() {
  let at = ''; const on = Panel.followOn();
  for (const id of state.order) { const b = state.blocks.get(id), el = $('b-' + id); if (!el || !b) continue; const g = b.pg, k = g ? g.r + ':' + g.p : ''; const want = !!g && (!!g.q || (on && k !== at)); if (g) at = k; let m = el.querySelector(':scope > .pgmk');
    if (!want) { if (m) m.remove(); continue; } if (!m) { m = document.createElement('button'); m.className = 'pgmk'; m.contentEditable = 'false'; m.title = 'Go to this page of the reading'; el.appendChild(m); } const t = 'p. ' + g.p; if (m.textContent !== t) m.textContent = t; }
}
$('blocks').addEventListener('mousedown', e => { if (e.target.closest('.pgmk')) { e.preventDefault(); e.stopPropagation(); } }, true);
$('blocks').addEventListener('click', e => { const m = e.target.closest('.pgmk'); if (!m) return; e.preventDefault(); e.stopPropagation(); const b = state.blocks.get(m.closest('.blk').dataset.id); if (b && b.pg) Panel.openSource(b.pg); }, true);
// PDFs dropped anywhere on the page are added to this course's readings and opened
{ let n = 0; const has = e => !!(e.dataTransfer && [...e.dataTransfer.types].includes('Files')); const tip = on => { let t = $('dropTip'); if (!on) { n = 0; if (t) t.remove(); return; } if (t) return; t = document.createElement('div'); t.id = 'dropTip'; t.setAttribute('aria-label', 'Drop the PDF'); t.innerHTML = '<div class="rdpic"></div>'; document.body.appendChild(t); };
  const pdf = e => { const it = [...(e.dataTransfer.items || [])]; return !it.length || it.some(x => x.type === 'application/pdf'); };
  addEventListener('dragenter', e => { if (has(e)) { n++; if (pdf(e)) tip(true); } }); addEventListener('dragleave', e => { if (has(e) && --n <= 0) tip(false); });
  addEventListener('drop', e => { tip(false); if (!has(e)) return; const inPanel = !!(e.target.closest && e.target.closest('#rpanel,#epLayer,#pgread')) && Panel.tab !== 'chat'; const f = [...e.dataTransfer.files].filter(x => x.type === 'application/pdf' || /\.pdf$/i.test(x.name) || (inPanel && /^image\//.test(x.type))); if (!f.length) return; e.preventDefault(); e.stopPropagation(); Panel.addPdf(f); }, true); }
{ const sync = () => { clearTimeout(Panel._syT); Panel._syT = setTimeout(() => Panel.syncEp(), 0); };
  new MutationObserver(sync).observe($('rbody'), { childList: true }); new MutationObserver(sync).observe($('rpanel'), { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] }); addEventListener('resize', sync); }
$('readBtn').onclick = () => Panel.toggle('read');
$('chatBtn').onclick = () => Ask.open({ toggle: true });
$('chatBtn').addEventListener('mousedown', e => e.preventDefault()); // (the selected words or the caret stay: that is what the question is about)
$('rclose').onclick = () => Panel.close();
$('rtabs').addEventListener('click', e => { const b = e.target.closest('[data-ptab]'); if (b && Panel.tab !== b.dataset.ptab) Panel.open(b.dataset.ptab); });
$('rtabs').addEventListener('keydown', e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const o = [...$('rtabs').children].find(b => b.dataset.ptab !== Panel.tab); if (o) { Panel.open(o.dataset.ptab); o.focus(); } });
$('rclose2').onclick = () => { scrFull(false); Panel.closeScr(); };
// scratch paper: fill the whole window, or go back to the side panel
function scrFull(on) {
  if (on === undefined) on = !document.body.classList.contains('scrfull');
  if (on === document.body.classList.contains('scrfull')) return;
  const pad = document.querySelector('#rbody2 .scrpad'); const inner = (el) => { const cs = getComputedStyle(el); return el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0); };
  if (on && pad) Scratch.baseW = inner(pad);
  document.body.classList.toggle('scrfull', on); const b = $('scrFull');
  const bx = pad && pad.querySelector('.drawbox'); if (bx) bx.style.width = Scratch.boxW(); if (b) { b.innerHTML = on ? Panel.IC.side : Panel.IC.big; b.title = on ? 'Back to the side panel (Esc)' : 'Fill the window (Esc to go back)'; b.setAttribute('aria-label', b.title.replace(/ \(.*/, '')); }
  requestAnimationFrame(() => { const c = Scratch.b && Ink.ctl[Scratch.b.id]; if (c) c.repaint(); });
}
$('scrFull').innerHTML = Panel.IC.big; $('scrFull').onclick = () => scrFull();
document.addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('scrfull') && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('.dlabel-wrap,.modal,.menu'))) { e.preventDefault(); e.stopPropagation(); scrFull(false); } }, true);
// drag the bar between the two parts of the panel (remembered); double-click splits it evenly
(function () {
  const bar = $('rsplit'), rp = $('rpanel'); let drag = null;
  const set = (pct, save) => { pct = Math.max(15, Math.min(85, pct)); rp.style.setProperty('--rsh', pct + '%'); if (save) lsSet('nb.rsh', String(Math.round(pct))); };
  const sv = +(lsGet('nb.rsh') || 0); if (sv) set(sv);
  bar.addEventListener('pointerdown', e => { e.preventDefault(); bar.setPointerCapture(e.pointerId); drag = rp.querySelector('.rmain').getBoundingClientRect().top; bar.classList.add('on'); document.body.classList.add('rsdrag'); });
  bar.addEventListener('pointermove', e => { if (drag == null) return; const r = rp.getBoundingClientRect(); const top = rp.querySelector('.rmain').getBoundingClientRect().top; set((e.clientY - top) / (r.bottom - top) * 100); });
  const end = () => { if (drag == null) return; drag = null; bar.classList.remove('on'); document.body.classList.remove('rsdrag'); const v = parseFloat(rp.style.getPropertyValue('--rsh')); if (v) lsSet('nb.rsh', String(Math.round(v))); };
  bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end);
  bar.addEventListener('dblclick', () => set(50, true));
})();
$('rbody').addEventListener('click', e => {
  const r = e.target.closest('.routline a.ref[data-ref]'); if (r) { e.preventDefault(); jumpTo(r.dataset.ref); return; }
  const j = e.target.closest('[data-ojump]'); if (j) { jumpTo(j.dataset.ojump); return; }
  if (e.target.closest('[data-omake]')) makeOutline();
});
const rpClick = e => {
  const P = Panel;
  if (e.target.closest('#addPdf')) { P.pickPdf(); return; }
  if (e.target.closest('#addLink')) {
    const m = modal('<div style="width:min(440px,calc(100vw - 48px))"><b>Add a link</b><input class="inlinein" id="lkT" placeholder="Title" style="margin-top:8px"><input class="inlinein" id="lkU" placeholder="https://…" style="margin-top:6px"><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" id="lkOk">Add</button></div></div>');
    $('lkT').focus(); $('lkOk').onclick = () => { let u = $('lkU').value.trim(); if (!u) return; if (!/^https?:\/\//.test(u)) u = 'https://' + u; P.readings.push({ id: uid('r'), kind: 'link', title: $('lkT').value.trim() || u, url: u, added: now() }); P.saveReadings(); P.render(); m.remove(); };
    return;
  }
  const r = e.target.closest('[data-r]'); if (r) { const rd = P.readings.find(x => x.id === r.dataset.r); if (rd) P.openReader(rd); return; }
  const srm = e.target.closest('[data-srm]'); if (srm) { sideReadingMenu(srm); return; }
  const rup = e.target.closest('[data-rup]'); if (rup) { const rd = P.readings.find(x => x.id === rup.dataset.rup); if (rd) P.reuploadPdf(rd); return; }
  if (rdClick(e)) return;
  const cxb = e.target.closest('[data-cx]'); if (cxb) { P.chatAct(cxb.dataset.cx, cxb); return; }
  const q = e.target.closest('[data-q]'); if (q) { P.send(q.dataset.q); return; }
  if (e.target.closest('#chatSend')) { const t = $('chatIn'); P.send(t.value); return; }
  if (e.target.closest('#chatStop')) { P.stopChat(); return; }
  if (e.target.closest('#chatClear')) { const old = P.chat, cd = P.chatDoc || state.docId; if (!old || !old.length) return; P.chat = []; P.saveChatFor(cd, P.chat); P.render(); toast('Chat cleared', 'Undo', () => { P.saveChatFor(cd, old); if (P.chatDoc === cd && state.docId === cd) { P.chat = old; P.render(); } }); return; }
  const cm = e.target.closest('[data-cm]');
  if (cm && cm.dataset.cm === 'mode') { const m = cm.dataset.mode; P.send(Ask.MODES[m].label, { noCtx: true, mode: m }); return; }
  if (cm && cm.dataset.cm === 'connect') { Ask.connect(); return; }
  if (cm && cm.dataset.cm === 'keep') { const x = P.chat[+cm.dataset.k]; if (x) Ask.keepOpen({ cid: 'chat:' + cm.dataset.k, bid: [x.bid, state.editing, selIds().pop()].find(i => i && state.blocks.has(i)), text: normClaude(x.text), paint: () => P.render(true) }); return; }
  if (cm && cm.dataset.cm === 'opensaved') { const x = P.chat[+cm.dataset.k]; const s = x && x.saved; if (!s) return;
    // (the block can change id: an empty line it was saved after takes it in when the note reloads, so look for the answer's opening words too)
    const find = () => { if (state.blocks.has(s.b)) return s.b; const key = String(x.text).replace(/\s+/g, ' ').trim().slice(0, 32); if (key.length < 8) return null; for (const id of state.order) { const b = state.blocks.get(id); if (b && String(b.text || '').replace(/\s+/g, ' ').includes(key)) return id; } return null; };
    const go = () => { const id = find(); if (id) { if (id !== s.b) { s.b = id; P.saveChat(); } jumpTo(id); } else toast('That part of your notes is no longer there'); };
    if (s.doc && s.doc !== state.docId) { if (!state.docs.has(s.doc)) { toast('That note is no longer there'); return; } openDoc(s.doc); setTimeout(go, 500); } else go(); return; }
  if (cm && cm.dataset.cm === 'unmark') { const x = P.chat[+cm.dataset.k]; if (!x || !x.marks || Ann.rid !== x.rid) return; for (const m of x.marks) Ann.remove('box:' + m.bid, true); delete x.marks; delete x.markMiss; P.saveChat(); P.render(true); toast('Highlights removed'); return; }
  if (cm && cm.dataset.cm === 'retry') { const k = +cm.dataset.k, x = P.chat[k], qm = P.chat[k - 1]; if (!x || !qm || qm.role !== 'user' || P.chat.some(y => y.live)) return; P.chat.splice(k - 1, 2); P.saveChat(); P.render(true); if (qm.at && qm.rid && P.reader && P.reader.r.id === qm.rid) { const a = qm.at; if (a.q) P.ctx.sel = { t: a.q, p: a.p, p2: 0, f: a.f, rid: qm.rid }; else if (a.r) P.ctx.area = { p: a.p, r: a.r, f: a.f, rid: qm.rid }; } P.send(qm.text, { bid: x.bid, mode: qm.mode || '' }); return; }
  if (cm && (cm.dataset.cm === 'ins' || cm.dataset.cm === 'aside')) { const x = P.chat[+cm.dataset.k]; if (!x) return; // after the block you asked from (or are on now), as text + equation blocks
    const after = [x.bid, state.editing, selIds().pop()].find(i => i && state.blocks.has(i)) || state.order[state.order.length - 1]; if (state.editing) stopEdit();
    const made = insertBlocksAfter(after, chatBlocks(x.text, cm.dataset.cm === 'aside' ? { aside: { t: now(), by: 'claude' } } : null), 'insert Claude’s answer'); if (made[0]) { x.saved = { doc: state.docId, b: made[0] }; P.saveChat(); P.render(true); toast('Saved to your note', 'Undo', undo); } return; }
  if (cm) { const x = P.chat[+cm.dataset.k]; if (!x) return; if (cm.dataset.cm === 'copy') { const v = cm.closest('.msg') && cm.closest('.msg').querySelector('.view'); let c = null; if (v) { const r = document.createRange(); r.selectNodeContents(v); try { c = richSelText(r); } catch (er) {} } copyText(c && c.plain ? c.plain : x.text, 'Copied', c && c.plain ? c.html : ''); } }
};
$('rpanel').addEventListener('click', rpClick);
$('rpanel').addEventListener('change', e => { const c = e.target.closest && e.target.closest('[data-cp]'); if (!c) return; ChatPrefs.set(c.dataset.cp, c.type === 'checkbox' ? c.checked : c.value); Panel.paintChips(); }); // Chat settings
// the reader's buttons (its toolbar, the strip of the tool in use, find), in the panel, the main area and over the viewer
const rdClick = e => {
  const P = Panel, R = P.reader; if (!R) return false; const ec = e.target.closest('[data-ec]'); if (ec) { P.epPick(ec.closest('[data-ek]').dataset.ek, ec.dataset.ec); return true; }
  const fz = e.target.closest('[data-efs]'); if (fz) { P.epFontStep(+fz.dataset.efs); return true; } const rd = e.target.closest('[data-rd]'); if (!rd) return false; const k = rd.dataset.rd;
  if (k === 'back') { const pg = P.page; lsSet('nb.lastR.' + state.docId, ''); P.closeReader(); if (pg) P.open('read'); else P.render(); return true; }
  if (k === 'close') { P.closeReader(); return true; } if (!R.docId) return true;
  if (k === 'side') P.setPage(false); else if (k === 'big') P.setPage(true); else if (k === 'more') P.rdMenu(rd);
  else if (k === 'zi' || k === 'zo' || k === 'fit') P.epZoom(k === 'zi' ? 1 : k === 'zo' ? -1 : 0);
  else if (k === 'find') { const f = document.querySelector('#epLayer .rdfind'); if (f && !f.hidden) P.closeFind(); else P.openFind(); } else if (k === 'fnext' || k === 'fprev') P.stepHit(k === 'fnext' ? 1 : -1); else if (k === 'fclose') P.closeFind();
  else if (k === 'highlight') { let s = null; try { const Q = R.reg.getPlugin('selection').provides(); s = (Q.forDocument ? Q.forDocument(R.docId) : Q).getFormattedSelection(); } catch (x) {} if (s && s.length && !P.toolId(R)) { PdfBub.hide(); P.highlightSel(R); } else P.epTool('highlight'); }
  else if (k === 'ink') P.epTool('ink'); else if (k === 'area') P.modeOn(R, 'nbBox'); else if (k === 'erase') P.modeOn(R, 'nbErase'); else if (k === 'done') P.epTool(null);
  else if (k === 'undo' || k === 'redo') P.hist(k); return true;
};
$('pgread').addEventListener('click', rdClick); $('epLayer').addEventListener('click', rdClick);
$('epLayer').addEventListener('mousedown', e => { if (e.target.closest('.rdtool')) e.preventDefault(); });
// scrolling over the margin or the title scrolls the PDF, as it would scroll the note (a long comment thread still scrolls itself)
$('pgread').addEventListener('wheel', e => {
  const R = Panel.reader; e.stopPropagation(); if (!R || !R.reg || !Panel.page) return;
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); return; }
  for (let n = e.target; n && n !== e.currentTarget; n = n.parentElement) { if (n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)) { const up = e.deltaY < 0; if (up ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1) return; } }
  e.preventDefault(); try { const V = Panel.epVp(R); const m = V.getMetrics(); V.scrollTo({ x: m.scrollLeft, y: Math.max(0, m.scrollTop + (e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY)), behavior: 'instant' }); } catch (x) {}
}, { passive: false });
// working in a card (typing a reply, editing) makes it the selected one: it stays next to its mark and the others make room
// typing in a comment card changes its height: the cards below make room
document.addEventListener('input', e => { if (Panel.page && e.target.closest && e.target.closest('.reader.pg .rcmts')) requestAnimationFrame(() => Ann.layoutPg()); });
// while a reading fills the page the note is hidden underneath: keys meant for it (Backspace, typing, paste, ⌘Z) must not change it
// unseen. ⌘Z / ⌘⇧Z undo / redo your marks on the PDF, ⌘F searches the PDF.
window.addEventListener('keydown', e => {
  if (!Panel.page || !Panel.reader || e.defaultPrevented) return; const t = e.target;
  if (t && t.closest && t.closest('textarea,input,select,[contenteditable],embedpdf-container,.modal,.menu,.annpop,.rpanel')) return;
  const mod = e.metaKey || e.ctrlKey, k = (e.key || '').toLowerCase(); const R = Panel.reader;
  if (mod && !e.altKey && (k === 'z' || k === 'y')) { e.preventDefault(); e.stopPropagation(); Panel.hist(k === 'y' || e.shiftKey ? 'redo' : 'undo'); return; }
  if (mod && k === 'f') { e.preventDefault(); e.stopPropagation(); Panel.openFind(); return; }
  if (e.key === 'Escape' || e.key === 'Tab' || (mod && /^[cp=+\-0]$/.test(k))) return;
  if (e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter' || (mod && /^[abdeiukvx.,/;]$/.test(k)) || (!mod && e.key.length === 1)) e.stopPropagation(); // (the PDF's own Delete for a selected mark still runs)
}, true);
['paste', 'cut'].forEach(ty => window.addEventListener(ty, e => { if (!Panel.page) return; const t = e.target; if (t && t.closest && t.closest('textarea,input,[contenteditable],math-field,embedpdf-container,.modal,.annpop,.rpanel')) return; e.stopPropagation(); }, true));
// the little bar next to what you selected in the PDF: words (highlight, quote, ask), part of a page (ask, put in notes, comment) or a mark
const PdfBub = {
  el: null, kind: null, a: null,
  open(kind, html, box, act) {
    let d = this.el; if (!d) { d = this.el = document.createElement('div'); d.className = 'selbub pdfbub'; d.setAttribute('role', 'toolbar'); d.setAttribute('aria-label', 'Selection'); document.body.appendChild(d); d.addEventListener('mousedown', e => e.preventDefault());
      d.addEventListener('click', e => { const R = Panel.reader, k = e.target.closest('[data-pb]'); if (!R) return; if (!k) { rdClick(e); return; } const f = this.act; if (k.dataset.pb !== 'stay') this.hide(); f(k.dataset.pb); }); }
    if (d._h !== html || d.hidden) { d._h = html; d.innerHTML = html; } this.kind = kind; this.box = box; this.act = act; d.hidden = false; this.place();
  },
  hide() { if (this.el) this.el.hidden = true; if (this.kind === 'area' && Panel.reader && Panel.reader.live) Panel.reader.live.hidden = true; this.kind = this.a = this.box = null; },
  place() { // above it, or under it near the top; gone while it's scrolled out of view
    const d = this.el, u = this.box && this.box(); const L = $('epLayer').getBoundingClientRect(); if (!u || u.bottom < L.top || u.top > L.bottom) { d.style.visibility = 'hidden'; return; } d.style.visibility = '';
    const w = d.offsetWidth, h = d.offsetHeight; d.style.left = Math.max(4, Math.min(innerWidth - w - 4, Math.max(L.left + 4, Math.min(L.right - w - 4, (u.left + u.right) / 2 - w / 2)))) + 'px';
    d.style.top = (u.top - h - 8 < L.top + 4 ? Math.min(L.bottom - h - 4, u.bottom + 8) : u.top - h - 8) + 'px';
  },
  follow(R) { if (!this.kind) return; if (this.a && R.live) Panel.drawLive(R, this.a.i, this.a.rc); this.place(); },
  un(R, list) { let u = null; for (const [i, rc] of list) { const r = Panel.epScreenRect(R, i, rc); if (r) u = u ? { left: Math.min(u.left, r.left), top: Math.min(u.top, r.top), right: Math.max(u.right, r.right), bottom: Math.max(u.bottom, r.bottom) } : r; } return u; },
  async sel(R) {
    if (Panel.reader !== R || !Ann.data || Panel.toolId(R)) return; // (the Highlight / Underline tool made a mark of it)
    const s = await Panel.epSelection(R); if (!s || Panel.reader !== R) return;
    this.open('sel', '<button data-pb="hl"' + Ask.says('Highlight') + '><i class="hdot" style="background:' + Panel.EPC.hl[Panel.epColor('hl')] + '"></i></button><button data-pb="quote" title="Quote in notes">Quote</button><i class="vsep"></i><button data-pb="explain">Explain</button><button data-pb="ask">Ask</button>', () => this.un(R, s.f.map(f => [f.pageIndex, f.rect])), k => {
      if (k === 'hl') Panel.highlightSel(R, s); else if (k === 'ask' || k === 'explain') Panel.ask({ sel: s, mode: k === 'explain' ? k : '' }); else { const id = Panel.quote(R, s.t, s.p, s.p2); if (id) Panel.highlightSel(R, s, { note: { d: state.docId, b: id } }); else Panel.clearSelText(R); } });
  },
  area(R, a) {
    this.open('area', '<button data-pb="notes">Put in notes</button><i class="vsep"></i><button data-pb="explain">Explain</button><button data-pb="ask">Ask</button>', () => Panel.epScreenRect(R, a.i, a.rc), k => { if (k === 'ask' || k === 'explain') Panel.ask({ area: a, mode: k === 'explain' ? k : '' }); else Panel.areaToNotes(R, a); });
    this.a = a; Panel.drawLive(R, a.i, a.rc);
  },
  mark(R, sel) {
    const o = sel[0], one = sel.length === 1, kind = Panel.epMarkKind(o), words = one && [9, 10].includes(o.type); const hex = String(o.type === 3 ? o.fontColor : o.strokeColor || o.color || '').toLowerCase(), pal = Panel.EPC[kind], cur = Object.keys(pal).find(c => pal[c].toLowerCase() === hex);
    if (o.type === 5) return; const t = words && o.custom && o.custom.text, nt = words && Panel.noteOf(o);
    this.open('mark', Panel.colsHtml(kind, cur) + (o.type === 3 ? Panel.sizeHtml(o.fontSize) : '') + (nt ? '<button data-pb="note" title="' + esc((state.docs.get(nt.d) || {}).title || '') + '">Show in notes</button>' : t ? '<button data-pb="quote">Quote</button>' : '') + (words ? '<button data-pb="ask">Ask</button>' : '') + '<button data-pb="del" title="Delete (Del)" aria-label="Delete">' + Panel.IC.del + '</button>', () => this.un(R, sel.map(x => [x.pageIndex, x.rect])), k => {
      const S = Panel.epAnn(R); if (k === 'del') sel.forEach(x => S.deleteAnnotation(x.pageIndex, x.id)); else if (k === 'ask') Panel.ask({ mark: o }); else if (k === 'note') Panel.openQuote(nt); else if (k === 'quote') { const id = Panel.quote(R, pdfWords(t), o.pageIndex + 1); if (id) try { S.updateAnnotation(o.pageIndex, o.id, { custom: Object.assign({}, o.custom, { note: { d: state.docId, b: id } }) }); } catch (e) {} } });
  }
};
document.addEventListener('pointerdown', e => { if (PdfBub.kind && !(e.target.closest && e.target.closest('.pdfbub'))) { const k = PdfBub.kind; PdfBub.hide(); if (k === 'sel' && Panel.reader && !(e.composedPath().includes($('epLayer')))) Panel.clearSelText(Panel.reader); } }, true);

// ---------------------------------------------------------------- let Claude read the course readings (whole PDFs, searched page by page)
// Triggered by words like "book", "reading", "appendix", "chapter 8", "p. 114", or a #tag (#book, #reading, or a word from a reading's title).
const Books = {
  text: {},
  STOP: new Set('the and for with that this what does from have into about which there their then than they them when where your you are was were how why can could would should will just also only some more most such each other these those over under onto its it’s isn’t don’t check look see book textbook reading readings please explain mean means meaning page pages chapter section appendix draft notes lecture slide slides read handout pdf paper them'.split(' ')),
  async list() {
    const key = Panel.slug(Panel.curCourse());
    let rs = Panel._loaded === key ? Panel.readings : null;
    if (!rs) { try { if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); rs = (d.exists && plainData(d).readings) || []; } else rs = JSON.parse(lsGet('nb.read.' + key) || '[]'); } catch (e) { rs = []; } }
    return (rs || []).filter(r => r && r.kind !== 'link' && r.asset && !r.missing);
  },
  async allList() { const key = Panel.slug(Panel.curCourse()); let rs = Panel._loaded === key ? Panel.readings : null;
    if (!rs) { try { if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); rs = (d.exists && plainData(d).readings) || []; } else rs = JSON.parse(lsGet('nb.read.' + key) || '[]'); } catch (e) { rs = []; } }
    return (rs || []).filter(r => r && (r.asset || r.kind === 'link')); },
  pages(r) {
    if (!this.text[r.asset]) this.text[r.asset] = (async () => {
      await pdfjsReady();
      const buf = await (await fetch(BLOB(r.asset))).arrayBuffer();
      const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise; const out = [];
      for (let i = 1; i <= pdf.numPages; i++) { const tc = await (await pdf.getPage(i)).getTextContent(); out.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ')); }
      try { pdf.destroy(); } catch (e) {} return out;
    })().catch(e => { delete this.text[r.asset]; throw e; });
    return this.text[r.asset];
  },
  wants(q) { q = String(q || ''); return /\b(books?|textbook|readings?|appendix|chapter|ch\.\s?\d|section\s+[A-Z]?\d|draft|the text|slides?|handouts?|pdfs?|papers?|articles?|annotations?)\b/i.test(q) || /\b(page|p\.|pp\.)\s?\d/i.test(q) || /(^|\s)#[A-Za-z]/.test(q) || /§/.test(q); },
  pick(rs, q) {
    const ql = q.toLowerCase(); const tags = (q.match(/#([A-Za-z][\w-]*)/g) || []).map(t => t.slice(1).toLowerCase()).filter(t => !/^(book|books|reading|readings|text|textbook)$/.test(t));
    const words = r => String(r.title || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !this.STOP.has(w));
    let hit = rs.filter(r => tags.some(t => String(r.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '').includes(t.replace(/[^a-z0-9]+/g, ''))));
    if (!hit.length) hit = rs.filter(r => words(r).some(w => new RegExp('\\b' + w + '\\b').test(ql)));
    if (!hit.length && /\bbook|textbook|draft\b/.test(ql)) hit = rs.filter(r => /book|draft|text/i.test(r.title || ''));
    return hit.length ? hit : rs;
  },
  terms(s) { return (String(s || '').toLowerCase().match(/[a-z][a-z0-9’'-]{2,}/g) || []).filter(w => !this.STOP.has(w)); },
  // the most relevant pages of the chosen readings, as text for the prompt
  // opts.full: the question names the readings → up to 45k characters of them; otherwise the ~14k most relevant (all of a short one)
  async prompt(q, extra, opts) {
    opts = opts || {}; const full = opts.full !== false;
    const all0 = await this.allList(); const all = all0.filter(r => r.kind !== 'link' && r.asset); const links = all0.filter(r => r.kind === 'link');
    const linkNote = links.length ? ' Also listed (web links you cannot open): ' + links.map(r => '“' + r.title + '”').join(', ') + '.' : '';
    if (!all.length) return full ? '\n\n(The student asked about the readings, but no PDFs are added under Reading for this course yet. Tell the student to add the PDF there so you can read it.' + linkNote + ')' : '';
    const rs = this.pick(all, q); const docs = [];
    for (const r of rs) { try { docs.push({ r, pages: await this.pages(r) }); } catch (e) {} }
    if (!docs.length) return '\n\n(This course has readings (' + all.map(r => '“' + r.title + '”').join(', ') + '), but they could not be opened just now — say so if the question needs them.)';
    const listNote = '\n\nCourse readings that you can read: ' + all.map(r => '“' + r.title + '”' + (r.pages ? ' (' + r.pages + ' pages)' : '')).join(', ') + '.' + linkNote;
    const scanned = docs.filter(d => d.pages.join('').replace(/\s+/g, '').length < 40 * d.pages.length).map(d => '“' + d.r.title + '”');
    const BUDGET = full ? 45000 : 14000; const total = docs.reduce((a, d) => a + d.pages.join('').length, 0);
    let chosen = [];
    if (total <= BUDGET) docs.forEach((d, di) => d.pages.forEach((t, i) => chosen.push([di, i])));
    else {
      const qt = this.terms(q), et = this.terms(extra).slice(0, 60); const w = {}; qt.forEach(t => w[t] = (w[t] || 0) + 2); et.forEach(t => w[t] = (w[t] || 0) + 0.5);
      const secs = (q.match(/\b[A-Z]?\d+(?:\.\d+)+\b/g) || []);
      const pg = (q.match(/\b(?:page|p\.|pp\.)\s?(\d{1,4})/gi) || []).map(x => +x.match(/\d+/)[0]);
      const heads = (q.match(/\b(?:chapter|appendix)\s+([A-Z]|\d+)\b/gi) || []).map(x => x.split(/\s+/).pop());
      const flat = []; docs.forEach((d, di) => d.pages.forEach((t, i) => flat.push({ di, i, t, tl: t.toLowerCase() })));
      const df = {}; for (const t of Object.keys(w)) df[t] = flat.filter(p => p.tl.includes(t)).length;
      for (const p of flat) {
        let sc = 0; for (const t of Object.keys(w)) { if (!df[t]) continue; const n = p.tl.split(t).length - 1; if (n) sc += w[t] * (1 + Math.log(n)) * Math.log(1 + flat.length / df[t]); }
        for (const sx of secs) if (p.t.includes(sx)) sc += 12 * (new RegExp('(^|\\n)\\s*' + sx.replace(/\./g, '\\.') + '\\s+[A-Z]').test(p.t) ? 2 : 1);
        const edge = p.t.trim().slice(0, 50) + ' ' + p.t.trim().slice(-30);
        for (const n of pg) if (new RegExp('(^|\\D)' + n + '(\\D|$)').test(edge)) sc += 60;
        for (const h of heads) if (new RegExp('(chapter|appendix)\\s+' + h + '\\b', 'i').test(p.t.slice(0, 300))) sc += 25;
        p.sc = sc;
      }
      const top = flat.filter(p => p.sc > 0).sort((a, b) => b.sc - a.sc);
      const key = p => p.di + ':' + p.i; const pick = new Map(); let used = 0;
      const add = p => { if (!p || pick.has(key(p)) || used + p.t.length > BUDGET) return; pick.set(key(p), p); used += p.t.length; };
      const at = (di, i) => flat.find(p => p.di === di && p.i === i);
      top.slice(0, 3).forEach(p => { add(p); add(at(p.di, p.i + 1)); add(at(p.di, p.i - 1)); });
      for (const p of top) { if (used > BUDGET - 500) break; add(p); }
      chosen = [...pick.values()].sort((a, b) => a.di - b.di || a.i - b.i).map(p => [p.di, p.i]);
      if (!chosen.length) { if (!full) return listNote + ' None of their pages matched this question, so none are included; if the question needs them, ask the student to name the reading or a page (e.g. “slides p. 12”) — never say you can’t see the readings.'; chosen = docs[0].pages.slice(0, 6).map((t, i) => [0, i]); }
    }
    let s = listNote + '\n' + (full ? 'The student is asking you to use the course reading' + (docs.length > 1 ? 's' : '') + '. ' : 'Use them when they help answer the question. ') +
      (total <= BUDGET ? 'Here is the full text' + (docs.length > 1 ? ' of ' + docs.map(d => '“' + d.r.title + '”').join(' and ') : '') + '.' : 'The pages most relevant to the question were found and are given below.') +
      ' Base your answer on it, quote or paraphrase it faithfully, and say which reading and page you used (slide / page numbers as they appear in the text). Formulas drawn as pictures in a PDF don’t come through as text — if a gap matters, say what is missing.' + (scanned.length ? ' (' + scanned.join(', ') + ' look scanned: little or no text could be read from them.)' : '') + ' If the answer is not in these pages, say so — never say you can’t see the readings.\n';
    let cur = -1;
    for (const [di, i] of chosen) { if (di !== cur) { s += '\n=== ' + docs[di].r.title + ' ===\n'; cur = di; } s += '\n[PDF page ' + (i + 1) + ']\n' + docs[di].pages[i].trim() + '\n'; }
    return s;
  }
};
$('rpanel').addEventListener('mousedown', e => { if (e.target.closest('.cchips')) e.preventDefault(); }); // (the Ask box keeps the caret)
$('rpanel').addEventListener('keydown', e => { if (e.target.id === 'chatIn' && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && (ChatPrefs.get('enter') ? !e.shiftKey && !e.altKey : e.metaKey || e.ctrlKey)) { e.preventDefault(); Panel.send(e.target.value); }
  if (e.key === 'Escape' && Panel.cview !== 'chat' && e.target.closest && e.target.closest('.chat')) { e.stopPropagation(); Panel.cview = 'chat'; Panel.render(); } }); // Enter sends, Shift+Enter is a new line (⌘/Ctrl+Enter still sends); Chat settings: Enter adds a line, ⌘/Ctrl+Enter sends
$('rpanel').addEventListener('input', e => { const t = e.target; if (t.matches && t.matches('.hsearch')) { Panel.histQ = t.value; const h = t.closest('.rbody'); if (h) Panel.fillHist(h); return; } if (t.id !== 'chatIn') return; Panel.draft = t.value; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, Math.max(120, innerHeight * 0.4)) + 'px'; }); // the Ask box grows with what you type

  return { Ann, pdfjsReady, Panel, pageMarks, Books };
};
