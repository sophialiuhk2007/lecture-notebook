/* A PDF as typed notes: Claude reads a few pages at a time and writes them as blocks of a new note.
   The one place where the PDF side (js/pdf.js) writes a note; app.js calls NBPdfToNotes(host) once. */
window.NBPdfToNotes = function (H) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  // small helpers
  const { esc, now, uid, lsGet, lsSet, cap1 } = H;
  // keeping things
  const { Store, BLOB } = H;
  // the window
  const { toast, modal } = H;
  // the notes
  const { state, openDoc, trashDoc, liveDocs, renderSide, newBlock, insertBlocksAfter, sortOrder, renderBlock, renderAll, change } = H;
  // asking for blocks and reading the reply
  const { getSample, aiModelOpts, aiModelPicker, aiModelRead, BLOCK_SCHEMA, parseJSONReply, normBlocks, joinSpecs, noImgErr, SAMPLE_STOP, cvErr } = H;
  // the PDF side (js/pdf.js)
  const { pdfjsReady, Panel } = H;

// ---- ✦ Convert a PDF reading into typed notes (Nov 12, user). A new note in the same course; Claude reads a few pages at a time
// (their text AND a picture of each page, for the math and the figures) and writes them as the notebook's blocks. The blocks arrive
// while you watch; Stop keeps what is done. The reading itself (and your marks on it) is not changed.
// pages as "pp. 1–4, 7" (for the note's first line and the dialog)
function pageRanges(ps) { const a = [...new Set(ps)].sort((x, y) => x - y); const out = []; for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(i === j ? '' + a[i] : a[i] + '–' + a[j]); i = j; } return (a.length > 1 ? 'pp. ' : 'p. ') + out.join(', '); }
async function convertReading(r, again) {
  if (!r || r.kind === 'link') return;
  if (convertReading.busy) { toast('A reading is already being converted — stop it first (card in the corner)'); return; } // two runs used to stack two cards
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  let pdf; try { await pdfjsReady(); pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await (await fetch(BLOB(r.asset || r.ann))).arrayBuffer()) }).promise; } catch (e) { toast('Couldn’t open this PDF'); return; }
  const N = pdf.numPages; const cur = Panel.reader && Panel.reader.r === r ? Panel.reader.page : 1;
  // notes already made from this reading: continue them instead of starting a duplicate
  const prevNote = [...state.docs.values()].filter(d => d.fromReading === r.id && !d.trashed).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')))[0] || null;
  const nextP = prevNote && prevNote.cvPages && prevNote.cvPages.length ? Math.max(...prevNote.cvPages) + 1 : 0;
  let p0, p1, style, pref, into;
  if (again) ({ p0, p1, style, pref, into } = again);
  else {
    const st0 = lsGet('nb.cvStyle') || 'faithful';
    const pic = n => '<svg class="cvpic" viewBox="0 0 18 22" width="18" height="22" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><rect x="1" y="1" width="16" height="20" rx="2"/><path d="' + Array.from({ length: n }, (_, i) => 'M4.500 ' + (n > 3 ? 4.800 + i * 2.500 : 6 + i * 5) + 'h9').join('') + '"/></svg>';
    const m = modal('<div class="cvdlg" style="width:min(470px,calc(100vw - 48px))"><b>✦ Convert “' + esc(r.title) + '” to notes</b>' +
      (prevNote ? '<div class="cvrow"><span>Into</span><label><input type="radio" name="cvinto" value="cont" checked> Continue “' + esc(prevNote.title || '') + '”' + (prevNote.cvPages && prevNote.cvPages.length ? ' <span class="hint">(has ' + pageRanges(prevNote.cvPages) + ')</span>' : '') + '</label><label><input type="radio" name="cvinto" value="new"> A new note</label></div>' : '') +
      '<div class="cvrow"><span>Pages</span><input type="number" class="inlinein" data-cv="p0" min="1" max="' + N + '" value="' + (nextP && nextP <= N ? nextP : 1) + '"> – <input type="number" class="inlinein" data-cv="p1" min="1" max="' + N + '" value="' + N + '"><span class="hint">of ' + N + '</span>' + (cur > 1 ? '<button class="lnk muted" data-cv="here">from p. ' + cur + '</button>' : '') + '</div>' +
      '<div class="cvrow"><span>Style</span><label><input type="radio" name="cvst" value="faithful"' + (st0 !== 'condensed' ? ' checked' : '') + '> ' + pic(6) + 'Full</label><label><input type="radio" name="cvst" value="condensed"' + (st0 === 'condensed' ? ' checked' : '') + '> ' + pic(3) + 'Short</label></div>' +
      '<div class="cvrow"><span>Claude</span>' + aiModelPicker() + '</div>' +
      '<div style="display:flex;gap:6px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-cv="go">Convert</button></div></div>');
    const q = (k) => m.querySelector('[data-cv="' + k + '"]');
    const hb = q('here'); if (hb) hb.onclick = () => { q('p0').value = cur; };
    m.querySelectorAll('input[name="cvinto"]').forEach(x => x.onchange = () => { q('p0').value = x.value === 'cont' && nextP && nextP <= N ? nextP : 1; });
    const go = await new Promise(res => { q('go').onclick = () => res(true); new MutationObserver((_, o) => { if (!m.isConnected) { o.disconnect(); res(false); } }).observe(document.body, { childList: true }); });
    if (!go) { pdf.destroy(); return; }
    p0 = Math.max(1, Math.min(N, Math.round(+q('p0').value || 1))); p1 = Math.max(1, Math.min(N, Math.round(+q('p1').value || N))); if (p1 < p0) [p0, p1] = [p1, p0];
    style = (m.querySelector('input[name="cvst"]:checked') || {}).value === 'condensed' ? 'condensed' : 'faithful'; lsSet('nb.cvStyle', style);
    const ci = m.querySelector('input[name="cvinto"]:checked'); into = prevNote && (!ci || ci.value === 'cont') ? prevNote.id : null;
    pref = aiModelRead(m); m.remove();
  }
  convertReading.busy = true;
  const lim = await sample.limits().catch(() => null); let noImg = !!(lim && !lim.images); // ask once whether pictures can be sent at all
  // the note: a new one opened with a first line saying where it came from, or the one being continued
  const src = state.docs.get(state.docId); const course = Panel.curCourse();
  let nm = into ? state.docs.get(into) : null; const fresh = !nm;
  if (!nm) { nm = { id: uid('d'), title: r.title + (style === 'condensed' ? ' — study notes' : ' — notes'), course, created: now(), updated: now(), fromReading: r.id, cvPages: [] };
    if (src && !src.trashed && (src.course || '') === course && src.section) nm.section = src.section;
    state.docs.set(nm.id, nm); Store.saveDoc(nm); }
  nm.cvPages = nm.cvPages || [];
  const headTxt = () => '_From the reading “' + String(r.title).replace(/[_*]/g, ' ') + '”, ' + (nm.cvPages.length ? pageRanges(nm.cvPages) : (p0 === p1 ? 'p. ' + p0 : 'pp. ' + p0 + '–' + p1)) + '_ — written by Claude from the PDF; check anything important against it.';
  const blocks0 = fresh ? [] : await Store.blocksOf(nm.id).catch(() => []);
  let headId = fresh ? null : ((blocks0.find(b => b.cvHead) || blocks0.slice().sort((a, b) => a.pos - b.pos).find(b => /^\*From the reading/.test(b.text || '')) || {}).id || null), lastPos = blocks0.reduce((a, b) => Math.max(a, b.pos || 0), 0);
  if (fresh) { const head = newBlock('p', { text: headTxt(), pos: 1024, cvHead: 1 }); Store.saveBlock(nm.id, head, 0); headId = head.id; lastPos = 1024; }
  if (state.docId !== nm.id) openDoc(nm.id); renderSide();
  // progress: a small card in the corner, so you can keep reading (or typing in the note) while it works
  const card = document.createElement('div'); card.className = 'cvcard';
  card.innerHTML = '<b>✦ Converting “' + esc(r.title) + '”</b><p class="hint cvst">Starting…</p><div class="cvbar"><i style="width:3%"></i></div><div class="cvbtns" style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" data-cv="stop">Stop</button></div>';
  document.body.appendChild(card); const cst = t => { card.querySelector('.cvst').textContent = t; };
  let stop = false, ctl = null;
  card.querySelector('[data-cv="stop"]').onclick = (e) => { if (!stop) { stop = true; cst('Stopping…'); e.target.textContent = 'Stop now'; } else if (ctl) ctl.abort(); };
  const per = Math.max(1, Math.min(style === 'condensed' ? 3 : 2, (lim && lim.images && lim.images.maxCount) || 3)); const total = p1 - p0 + 1;
  let done = 0, made = 0, stopErr = null, stoppedAt = 0; const fails = []; const tail = []; let carry = '', notation = '';
  const pageImg = async (pg) => { const v0 = pg.getViewport({ scale: 1 }); const sc = Math.min(2.5, 1300 / v0.width); const v = pg.getViewport({ scale: sc });
    const c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: v }).promise; return await new Promise(res => c.toBlob(res, 'image/jpeg', 0.8)); };
  const pageTxt = async (pg) => { const tc = await pg.getTextContent(); return tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' ').trim(); };
  // blocks go in without ending what you are typing: while you edit in this note they wait, and go in as soon as you leave the block
  const queue = []; const isOpen = () => state.docId === nm.id && state.loadedDoc;
  const place = (list, after) => { // after: block id to insert after (default: the end)
    if (!list.length) return;
    if (isOpen()) { const ids = insertBlocksAfter(after && state.blocks.has(after) ? after : (state.order[state.order.length - 1] || null), list, 'add converted pages'); made += list.filter(x => !x.cvFail).length; const lb = state.blocks.get(ids[ids.length - 1]); if (lb) lastPos = Math.max(lastPos, lb.pos); return; }
    let pos = lastPos + 1024, step = 1024;
    if (after) { const all = (Store.local.docs[nm.id] ? Object.values(Store.local.docs[nm.id].blocks) : []).sort((a, b) => a.pos - b.pos); const k = all.findIndex(b => b.id === after); if (k >= 0) { const nx = all[k + 1]; step = nx ? (nx.pos - all[k].pos) / (list.length + 1) : 1024; pos = all[k].pos + step; } }
    for (const x of joinSpecs(list)) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); delete nb.bbox; delete nb.cap; nb.pos = pos; pos += step; lastPos = Math.max(lastPos, nb.pos); Store.saveBlock(nm.id, nb, 0); if (!x.cvFail) made++; } // (you moved to another note)
  };
  const drop = (id) => { if (!id) return; if (isOpen() && state.blocks.has(id)) { change('remove note', [id], () => { state.blocks.delete(id); Store.deleteBlock(nm.id, id); sortOrder(); }); renderAll(); } else Store.deleteBlock(nm.id, id); };
  const flush = () => { while (queue.length && !(isOpen() && state.editing)) { const q = queue.shift(); if (q.drop) drop(q.drop); else place(q.list, q.after); } };
  const add = (list, after) => { if (!list.length) return; queue.push({ list, after }); flush(); };
  const dropBlock = (id) => { if (!id) return; queue.push({ drop: id }); flush(); }; // (in order, after the blocks that replace it)
  const flushT = setInterval(flush, 400);
  const findFail = (key) => { const inMem = isOpen() ? [...state.blocks.values()] : (Store.local.docs[nm.id] ? Object.values(Store.local.docs[nm.id].blocks) : []); const b = inMem.find(x => x.cvFail === key); return b ? b.id : null; };
  const STYLE = style === 'condensed'
    ? 'Write CONDENSED STUDY NOTES: keep every definition and every result with its exact hypotheses; one {"type":"box","kind":"intu"} line of intuition per main theorem; replace each proof by its key idea in 1–3 lines plus the one non-routine step; at most one short example per idea; end each section with a {"type":"box","kind":"sum"} summary box. Drop repetition, anecdotes and filler.'
    : 'Write FAITHFUL LECTURE NOTES: follow the pages in order and keep all of their content — definitions, results, proofs with their steps, examples, remarks and the explanations around them — in clear prose close to the original wording (you may tighten it slightly).';
  const fixedRules = '\nStructure: "h2" for sections, "h3" for subsections (don\'t repeat a heading that continues from the previous pages). Every definition / theorem / proposition / lemma / corollary / claim / proof / example / exercise / remark is ONE box of that kind (kinds def thm prop lem cor claim proof ex pencil rmk); a result and its proof are consecutive boxes; a box title is the result\'s name with its number in the source in parentheses, e.g. "Bayes\' rule (Thm 1.2)"; refer to results by name or as "(Thm 1.2)", never a bare "Theorem 4". Display math INSIDE a box goes on its own line as $$…$$ in that box\'s text; a {"type":"math"} block only between boxes. Lists as "- " lines; *…* only for a term being defined.' +
    '\nMath: LaTeX only, keeping the source\'s notation; the macros \\E \\PP \\R \\N \\Var \\Cov \\indep exist. A real mathematical error in the source → write the correct statement and add a {"type":"box","kind":"fix","title":"Correction","text":"The source has …; correct is … because …"}; fix typos silently. Skip running headers, footers, page numbers and the reference list. Describe a figure that matters in one sentence ("Figure 3: …").';
  const runPart = async (a, b, opts) => {
    opts = opts || {}; const lab = a === b ? 'page ' + a : 'pages ' + a + '–' + b;
    const pages = []; for (let i = a; i <= b; i++) pages.push(await pdf.getPage(i));
    const texts = await Promise.all(pages.map(pageTxt)); const imgs = noImg ? [] : (await Promise.all(pages.map(pageImg).map(p => p.catch(() => null)))).filter(Boolean);
    let next = ''; if (b < p1 && !opts.single) { try { next = (await pageTxt(await pdf.getPage(b + 1))).slice(0, 1500); } catch (e) {} }
    const mk = (withImg) => 'You are writing a strong math student\'s typed notes from ' + lab + ' of the reading "' + r.title + '"' + (course ? ' (course ' + course + ')' : '') + '. ' +
      (withImg ? 'The pictures are the pages in order; the extracted text below is for spelling only — read every formula from the pictures.' : 'Only the extracted page text is available (no pictures): symbols may be broken, so reconstruct the math carefully.') + '\n' + STYLE + fixedRules +
      '\nContinuity: ' + (tail.length ? 'the notes so far end with: ' + JSON.stringify(tail.join(' ').slice(-500)) + '.' : 'this is the start of the notes.') + (notation ? ' Notation fixed so far: ' + notation.slice(0, 600) + '.' : '') +
      (carry ? ' The previous part stopped before an unfinished result; its source text so far: <<<' + carry.slice(0, 3000) + '>>> — begin by writing that result in full.' : '') +
      (next ? ' The start of the next page is given only so you can see where an argument ends; if the last result on these pages is unfinished, stop before it and put its source text in "carry".' : '') +
      '\n' + texts.map((t, k) => '\n[page ' + (a + k) + ']\n' + (t || '(no text layer — read the picture)').slice(0, 9000)).join('') + (next ? '\n\n[start of the next page — don\'t convert]\n' + next : '') +
      '\n\n' + BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…],"notation":"symbols / conventions introduced on these pages, one short line (or empty)","carry":"source text of an unfinished last result (or empty)"}';
    const call = async (withImg) => { ctl = new AbortController(); let nb = 0;
      return await sample(mk(withImg), aiModelOpts(pref, Object.assign({ signal: ctl.signal, onText: u => { const k = (String(u.text).match(/"type"\s*:/g) || []).length; if (k !== nb) { nb = k; cst('Reading ' + lab + ' · ' + k + ' block' + (k > 1 ? 's' : '') + ' so far' + (total > 1 ? ' · ' + done + ' of ' + total + ' pages done' : '')); } } }, withImg && imgs.length ? { images: imgs } : {}))); };
    let rep; try { rep = await call(!noImg && imgs.length > 0); } catch (e) { if (noImgErr(e) && !noImg) { noImg = true; rep = await call(false); } else throw e; }
    let j = null, why = '';
    try { j = parseJSONReply(rep.text); } catch (e) { why = 'Claude’s answer wasn’t in a usable form'; }
    if (j && (j._partial || rep.truncated)) why = 'Claude’s answer was cut short';
    if (why && a < b) return { split: true, why };
    const out = j ? normBlocks(j.blocks).filter(x => x.type !== 'ink') : [];
    if (!out.length && !why) why = 'Claude’s answer came back empty';
    if (!out.length) throw { why };
    return { out, why, notation: j && typeof j.notation === 'string' ? j.notation : '', carry: j && typeof j.carry === 'string' && !why ? j.carry : '' };
  };
  const doPart = async (a, b, after, failKey) => {
    const lab = a === b ? 'page ' + a : 'pages ' + a + '–' + b;
    try {
      let rs = await runPart(a, b);
      if (rs.split) { // too long or malformed for several pages at once: once more, a page at a time
        for (let i = a; i <= b && !stopErr && !stoppedAt; i++) { if (stop && i > a) { stoppedAt = i; break; } cst('Reading page ' + i + ' on its own (' + rs.why.replace(/^./, x => x.toLowerCase()) + ')…'); await doPart(i, i, after); }
        if (failKey && !stopErr && !stoppedAt) dropBlock(findFail(failKey)); return;
      }
      const list = rs.out.slice(); if (rs.why) list.push({ type: 'box', kind: 'warn', title: cap1(lab), text: rs.why + ' — the end of ' + lab + ' may be missing; see the PDF.', cvFail: a + '-' + b });
      if (rs.why) fails.push({ a, b, why: rs.why });
      add(list, after); if (failKey) dropBlock(findFail(failKey));
      nm.cvPages = [...new Set(nm.cvPages.concat(Array.from({ length: b - a + 1 }, (_, k) => a + k)))]; Store.saveDoc(nm);
      tail.length = 0; tail.push(...rs.out.slice(-2).map(x => x.text || '')); carry = rs.carry || ''; if (rs.notation) notation = (notation ? notation + '; ' : '') + rs.notation;
    } catch (e) {
      if (e && e.code === 'cancelled') { stoppedAt = a; return; }
      if (e && SAMPLE_STOP.has(e.code)) { stopErr = e; stoppedAt = a; return; }
      const why = e && e.why ? e.why : cap1(cvErr(e));
      fails.push({ a, b, why });
      if (!failKey) add([{ type: 'box', kind: 'warn', title: cap1(lab), text: 'Claude couldn’t convert ' + lab + ' (' + why.replace(/^./, x => x.toLowerCase()) + ') — see the PDF, or use Retry on the progress card.', cvFail: a + '-' + b }], after);
    }
  };
  const runAll = async (from) => {
    for (let a = from; a <= p1 && !stop && !stopErr && !stoppedAt; a += per) {
      const b = Math.min(p1, a + per - 1); const lab = a === b ? 'page ' + a : 'pages ' + a + '–' + b;
      cst('Reading ' + lab + (total > 1 ? ' · ' + done + ' of ' + total + ' done' : '') + '…'); card.querySelector('.cvbar i').style.width = (3 + 94 * done / total) + '%';
      await doPart(a, b); if (!stopErr && !stoppedAt) done += b - a + 1;
    }
    if (stop && !stoppedAt && done < total) stoppedAt = p0 + done;
  };
  await runAll(p0);
  // the end: the first line says which pages are really in the note; anything left over gets a button on the card
  const finish = async () => {
    flush(); while (queue.length) { cst('Waiting for you to leave the block you’re typing in…'); await new Promise(res => setTimeout(res, 400)); flush(); }
    if (headId) { const t = headTxt(); const hb = isOpen() ? state.blocks.get(headId) : (Store.local.docs[nm.id] && Store.local.docs[nm.id].blocks[headId]); const lead = /^[_*]From the reading “[^\n]*?”, pp?\. [^_*\n]*[_*]/; const t2 = hb && lead.test(hb.text || '') ? hb.text.replace(lead, t.match(lead)[0]) : t; /* only the "From the reading …, pp. …" part: what you typed after it stays */
    if (hb && hb.text !== t2 && state.editing !== headId) { hb.text = t2; Store.saveBlock(nm.id, hb, 0); if (isOpen()) { const sl = $('b-' + headId) && $('b-' + headId).querySelector('.slot'); if (sl) sl.dataset.sig = ''; renderBlock(hb); } } }
    renderSide();
    const left = stoppedAt ? stoppedAt : 0; const failList = fails.filter(f => f.why !== 'stopped' && findFail(f.a + '-' + f.b));
    if (fresh && !made && !nm.cvPages.length) { // nothing converted: don't leave an empty note behind
      nm.trashed = now(); Store.saveDoc(nm); if (state.docId === nm.id) { const nx = liveDocs()[0]; if (nx) openDoc(nx.id); } renderSide();
    }
    if (!left && !failList.length) { clearInterval(flushT); card.remove(); convertReading.busy = false; try { pdf.destroy(); } catch (e) {}
      const msg = 'Notes made from “' + r.title + '”' + (fails.length ? ' (' + fails.length + ' part' + (fails.length > 1 ? 's' : '') + ' cut short — marked in the note)' : '');
      if (fresh) toast(msg, state.docId === nm.id ? 'Undo' : 'Open it', state.docId === nm.id ? () => trashDoc(nm.id) : () => openDoc(nm.id)); else if (state.docId === nm.id) toast(msg); else toast(msg, 'Open it', () => openDoc(nm.id));
      return; }
    const parts = [];
    if (left) parts.push((stopErr ? 'Stopped at p. ' + left + ': ' + cvErr(stopErr) + '.' : 'Stopped at p. ' + left + '.') + (nm.trashed ? ' Nothing was converted, so no note was made.' : ' Pages done are kept (' + (nm.cvPages.length ? pageRanges(nm.cvPages) : 'none') + ').'));
    if (failList.length) parts.push('Couldn’t convert ' + failList.map(f => f.a === f.b ? 'p. ' + f.a : 'pp. ' + f.a + '–' + f.b).join(', ') + ' (' + [...new Set(failList.map(f => f.why))].join('; ') + ').');
    card.querySelector('b').textContent = '✦ “' + r.title + '”'; cst(parts.join(' ')); card.querySelector('.cvbar').hidden = true;
    card.querySelector('.cvbtns').innerHTML = '<button class="btn" data-cv="close">Close</button>' + (failList.length ? '<button class="btn" data-cv="retry">Retry ' + (failList.length > 1 ? failList.length + ' parts' : 'it') + '</button>' : '') + (left ? '<button class="btn go" data-cv="cont">Continue from p. ' + left + '</button>' : '');
    const end = () => { clearInterval(flushT); card.remove(); convertReading.busy = false; try { pdf.destroy(); } catch (e) {} };
    card.querySelector('[data-cv="close"]').onclick = end;
    const rb = card.querySelector('[data-cv="retry"]'); if (rb) rb.onclick = async () => {
      card.querySelector('.cvbtns').innerHTML = ''; card.querySelector('.cvbar').hidden = false; stopErr = null; stoppedAt = 0; stop = false;
      const todo = failList.slice(); fails.length = 0;
      for (const f of todo) { if (stopErr || stoppedAt) break; cst('Retrying ' + (f.a === f.b ? 'p. ' + f.a : 'pp. ' + f.a + '–' + f.b) + '…'); const key = f.a + '-' + f.b; await doPart(f.a, f.b, findFail(key), key); }
      finish();
    };
    const cb = card.querySelector('[data-cv="cont"]'); if (cb) cb.onclick = () => { end(); convertReading(r, { p0: left, p1, style, pref, into: nm.trashed ? null : nm.id }); };
  };
  await finish();
}

  return { convertReading };
};
