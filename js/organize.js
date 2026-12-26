/* Organizing: finding your way between notes and inside one. The list of courses and notes, the outline, marks, search in every note, and the
   parts of a note that stay shut until you ask for them (proofs, examples, asides).
   app.js calls NBOrganize(host) once. Everything it uses of the notebook is listed below, by what it is for; H.SideNote, H.Panel, H.Ask, H.convertReading are
   made after it and are read when they are needed. app.js reaches only what is returned at the end.
   The Recall sheet is its own file (js/recall.js). Styles: css/shell.css, css/detail.css. Tests: tests/shell.test.js, tests/detail.test.js. */
window.NBOrganize = function (H) {
  'use strict';
  const $ = (id) => document.getElementById(id), patchHtml = window.NBRedraw;
  // small helpers
  const { esc, now, uid, plainData, isMac, lsGet, lsSet } = H;
  // what a note is made of
  const { C, KINDS, MARKS, state, ordered, plain, rowsOf, splitTitle, selSource, isInkDoc } = H;
  // keeping and undoing changes
  const { Store, setSave, change, undo } = H;
  // drawing blocks and words with math
  const { km, claudeHtml, inlineHtml, renderBlock, renderAll, viewHidden, barTitle, hlKeepText, wrapQuote } = H;
  // the notes and courses themselves
  const { openDoc, newDoc, importTex, duplicateDoc, convertInkDoc, trashDoc, trashDocs, restoreDoc, purgeDoc, liveDocs, moveDocToCourse, courseNames, sectionNames, renameCourse, makeFolder, folderDocs, dropFolders, newTarget } = H;
  // moving about, menus, comments
  const { jumpTo, openFind, openMenu, toast, stopEdit, insertAfter, selIds, setCmtsHidden, refreshCmtCards, askMark, Place } = H;

// ---------------------------------------------------------------- sidebar
// notes by course on top (#sideBody); the open note's outline or its marks below (#noteBody)
function setSide(t) { state.side = t; $('tOutline').setAttribute('aria-selected', t === 'outline'); $('tQs').setAttribute('aria-selected', t === 'qs'); foldNoteSide(false); renderNoteSide(); }
function foldNoteSide(on) { $('sideNote').classList.toggle('folded', on); $('sideNoteFold').setAttribute('aria-expanded', !on); $('sideNoteFold').setAttribute('aria-label', on ? 'Unfold' : 'Fold'); if (!on) olRoom(); } // (starts folded, in index.html; its height is measured while it shows)
$('tOutline').onclick = () => setSide('outline'); $('tQs').onclick = () => setSide('qs');
$('sideNoteFold').onclick = () => foldNoteSide(!$('sideNote').classList.contains('folded'));
$('docSearch').addEventListener('input', () => { $('sideNote').classList.toggle('searching', !!$('docSearch').value.trim()); renderSide(); });
$('docSearch').addEventListener('keydown', e => { if (e.key === 'Escape' && $('docSearch').value) { e.preventDefault(); e.stopPropagation(); $('docSearch').value = ''; $('sideNote').classList.remove('searching'); renderSide(); } });
$('newNoteBtn').onclick = () => { const tg = newTarget(); newDoc(tg.course, { section: tg.section }); };
$('newMoreBtn').onclick = e => openMenu(e.currentTarget, [
  { html: 'Handwritten note', fn: () => { const tg = newTarget(); newDoc(tg.course, { section: tg.section, ink: true }); } },
  { html: 'Course', fn: newCourse },
  { sep: 1 }, { html: 'Import LaTeX', fn: () => importTex() }]);
function newCourse() {
  const host = $('sideBody'), row = document.createElement('div'), slot = document.createElement('span'); row.className = 'newcourse'; row.append(slot); host.prepend(row); host.scrollTop = 0;
  inlineInput(slot, '', v => makeFolder(v)); row.querySelector('input').placeholder = 'Course name';
}
function collectMarks() {
  const out = [];
  for (const b of ordered()) {
    for (const k of Object.keys(b.marks || {})) if (MARKS[k]) out.push({ b, k, m: b.marks[k] });
    if (b.type === 'box' && b.kind === 'ask' && !(b.marks && b.marks.ask)) out.push({ b, k: 'ask', m: {}, box: true });
    if ((b.text || '').indexOf('??') >= 0 || (b.title || '').indexOf('??') >= 0) for (const n of C.collectInline((b.text || '') + '\n' + (b.title || ''), 'ask')) { const t = C.inlText(n.v); const key = 'q' + hash(t); out.push({ b, k: 'ask', m: (b.qa && b.qa[key]) || {}, inline: t, key }); }
  }
  return out;
}
function hash(s) { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); }
// courses in the order you dragged them into; the ones never moved follow by name, notes without a course last
function courseOrder() { try { return JSON.parse(lsGet('nb.courseOrder') || '[]'); } catch (e) { return []; } }
function sortCourses(names) {
  const o = courseOrder(), at = g => { const i = o.indexOf(g); return i < 0 ? 1e6 : i; };
  return names.sort((a, b) => a === 'No course' ? 1 : b === 'No course' ? -1 : at(a) - at(b) || a.localeCompare(b, undefined, { numeric: true }));
}
function moveCourse(g, to) { // to: -1 / 1 for one step, or the course it is dropped on: in front of it going up, after it going down ('' = the end)
  const names = sortCourses([...new Set([...state.docs.values()].filter(d => !d.trashed && d.course).map(d => d.course))]); const i = names.indexOf(g), down = names.indexOf(to) > i; if (i < 0) return;
  names.splice(i, 1);
  if (typeof to === 'number') names.splice(Math.max(0, Math.min(names.length, i + to)), 0, g); else { const j = names.indexOf(to); names.splice(j < 0 ? names.length : j + down, 0, g); }
  lsSet('nb.courseOrder', JSON.stringify(names)); renderSide();
}
// the day a note was made; left out when the title already says it
function noteDay(d) {
  if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}\b|\b\d{1,2}[\/.]\d{1,2}\b/i.test(d.title || '')) return '';
  const t = new Date(d.created || d.updated || NaN); if (isNaN(t)) return '';
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : (t.getFullYear() === new Date().getFullYear() ? dtf('md', { month: 'short', day: 'numeric' }) : dtf('my', { month: 'short', year: 'numeric' })).format(t);
}
const TWIST = '<svg class="tw" viewBox="0 0 10 6" width="10" height="6" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="m1 1 4 4 4-4"/></svg>';
const keptOpen = new Set(); // courses and sections you left by pressing a note in the list: they stay open, so nothing moves under the pointer
let sideQ = '', sideTop = 0; // the search in the list now, and where the list was before it
function renderSide() {
  const host = $('sideBody'); if (!host) return;
  $('courseList').innerHTML = courseNames().map(c => '<option value="' + esc(c) + '">').join(''); barTitle();
  renderNoteSide();
  if (state.sideDrag || host.querySelector('.inlinein')) return; // a drag, or a name being typed: the list is redrawn when it is done
  const q = fold($('docSearch').value.trim());
  const docs = liveDocs().filter(d => !q || fold((d.title || '') + ' ' + (d.course || '')).includes(q));
  const groups = new Map();
  for (const d of docs) { const g = d.course || 'No course'; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(d); }
  for (const f of folderDocs()) { const g = f.course || 'No course'; if (!groups.has(g) && (!q || fold(g + ' ' + (f.section || '')).includes(q))) groups.set(g, []); } // empty courses
  if (q) for (const d of liveDocs()) { const g = d.course || 'No course'; if (!groups.has(g) && sideReadMatch(g, q)) groups.set(g, []); } // a course whose readings match
  const ae0 = document.activeElement, refocus = ae0 && host.contains(ae0) ? sideKey(ae0) : null;
  let h = '';
  const names = sortCourses([...groups.keys()]);
  const rowOf = (d) => {
    const sp = splitTitle(d.title) || { name: d.title || 'Untitled', topic: '', date: '', tag: '' }, hint = sp.topic || sp.tag;
    const day = noteDay(d) || sp.date.replace(/^[a-z]+\.?,?\s+(?=\d|[a-z]{3})/i, '').replace(/^(\d+[\/.]\d+)[\/.]\d+$/, '$1');
    return '<div class="docrow" draggable="true" data-doc="' + esc(d.id) + '"' + (d.id === state.docId && !H.Panel.page ? ' aria-current="true"' : '') + '><button class="docitem" data-open="' + esc(d.id) + '" title="' + esc((d.title || 'Untitled') + (d.updated ? '\nEdited ' + fmtDate(d.updated) : '')) + '"><b>' + esc(sp.name) + '</b><span>' + (d.kind === 'ink' ? '<svg class="hw" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" role="img" aria-label="Handwritten"><path d="m3 13 .8-3.200L10.800 2.800l2.400 2.400L6.200 12.200z"/></svg>' : '') + esc(day) + '</span>' + (hint ? '<small>' + esc(hint) + '</small>' : '') + '</button><button class="more" data-dm="' + esc(d.id) + '" aria-label="Note options">⋯</button></div>';
  };
  const curDoc = state.docs.get(state.docId) || {};
  const none = (g, sec) => q ? '' : '<button class="fempty" data-first="' + esc(g) + '"' + (sec ? ' data-sec="' + esc(sec) + '"' : '') + '>Add the first note</button>';
  for (const g of names) {
    const list = groups.get(g).sort((a, b) => (b.created || '').localeCompare(a.created || ''));
    const curCourse = (curDoc.course || 'No course'); const closed = !q && (state.closed[g] !== undefined ? state.closed[g] : (g !== curCourse && names.length > 1 && !keptOpen.has(g)));
    h += '<div class="folder" data-course="' + esc(g) + '"><div class="fhead' + (closed ? ' closed' : '') + '" data-course="' + esc(g) + '"' + (g === 'No course' ? '' : ' draggable="true"') + ' tabindex="0" role="button" aria-expanded="' + !closed + '">' + TWIST + '<b>' + esc(g) + '</b><span class="n">' + list.length + '</span><button data-fa="new" title="New note in ' + esc(g) + '" aria-label="New note in ' + esc(g) + '">+</button><button data-fa="menu" title="Course options" aria-label="Course options">⋯</button></div>' +
      (closed ? '' : (() => {
        // sections inside a course (like OneNote): notes without a section first, then each section with its notes
        let out = list.filter(d => !d.section).map(rowOf).join('');
        const secs = [...new Set(list.filter(d => d.section).map(d => d.section).concat(q ? [] : folderDocs().filter(f => (f.course || 'No course') === g && f.section).map(f => f.section)))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
        for (const sname of secs) {
          const sl = list.filter(d => d.section === sname); const key = '§' + g + '/' + sname;
          const sc = !q && (state.closed[key] !== undefined ? state.closed[key] : !(curDoc.section === sname && curCourse === g) && !keptOpen.has(key));
          out += '<div class="sec" data-course="' + esc(g) + '" data-sec="' + esc(sname) + '"><div class="shead' + (sc ? ' closed' : '') + '" data-course="' + esc(g) + '" data-sec="' + esc(sname) + '" tabindex="0" role="button" aria-expanded="' + !sc + '">' + TWIST + '<b>' + esc(sname) + '</b><span class="n">' + sl.length + '</span><button data-sa="new" title="New note in ' + esc(sname) + '" aria-label="New note in ' + esc(sname) + '">+</button><button data-sa="menu" title="Section options" aria-label="Section options">⋯</button></div>' + (sc ? '' : '<div class="secbody">' + (sl.map(rowOf).join('') || none(g, sname)) + '</div>') + '</div>';
        }
        return (out + sideReadRows(g, q)) || none(g);
      })()) + '</div>';
  }
  const trash = [...state.docs.values()].filter(d => d.trashed && !d.folder);
  if (trash.length && !q) h += '<div class="folder trash"><div class="fhead' + (state.closed.__trash !== false ? ' closed' : '') + '" data-course="__trash" tabindex="0" role="button" aria-expanded="' + (state.closed.__trash === false) + '">' + TWIST + '<b>Trash</b><span class="n">' + trash.length + '</span></div>' +
    (state.closed.__trash !== false ? '' : trash.map(d => '<div class="docrow" data-doc="' + esc(d.id) + '"><button class="docitem" data-restore="' + esc(d.id) + '" title="Put it back"><b>' + esc(d.title || 'Untitled') + '</b><span>Restore</span></button><button class="more" data-purge="' + esc(d.id) + '" title="Delete forever" aria-label="Delete forever">✕</button></div>').join('') + '<button class="fempty" id="emptyTrash">Empty trash</button>') + '</div>';
  if (q.length >= 2) { const x = $('ftsHits'); h = h + '<div id="ftsHits" class="fts">' + (x ? x.innerHTML : '<div class="hint">Searching…</div>') + '</div>'; } // (what was found stays until the new hits are in)

  // several notes selected (Ctrl/⌘-click, Shift-click): highlight them and offer bulk moves
  const SS = state.sideSel; for (const id of [...SS]) { const m = state.docs.get(id); if (!m || m.trashed) SS.delete(id); }
  if (SS.size) h = '<div class="ssbar" role="toolbar" aria-label="Selected notes"><b>' + SS.size + ' selected</b><button class="lnk" data-ss="move">Move</button><button class="lnk" data-ss="trash">Trash</button><button class="lnk muted" data-ss="clear" title="Clear selection (Esc)" aria-label="Clear selection">✕</button></div>' + h;
  if (q && !sideQ) sideTop = host.scrollTop;
  patchHtml(host, h); sideCur();
  if (q !== sideQ) { host.scrollTop = q ? 0 : sideTop; sideQ = q; }
  if (SS.size) host.querySelectorAll('.docrow[data-doc]').forEach(r => r.classList.toggle('msel', SS.has(r.dataset.doc)));
  if (refocus && !host.contains(document.activeElement)) { const x = host.querySelector(refocus); if (x) x.focus({ preventScroll: true }); }
  if (q.length >= 2) Search.schedule($('docSearch').value.trim()); // (counted after folding: σ is a word)
}
// ---- after class: what to sort out in the open note. Places you were lost and questions you asked, each closed by one line in your own words
// (it goes to the Recall sheet), then the marks you made
const SVG = (d, w) => '<svg viewBox="0 0 18 18" width="' + (w || 16) + '" height="' + (w || 16) + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
const PIC = { lost: SVG('<circle cx="9" cy="9" r="6.500"/><path d="M7.200 7.300a1.900 1.900 0 1 1 2.600 1.800c-.6.300-.8.600-.8 1.200M9 12.600v.01"/>'), asked: SVG('<path d="M3 3.500h12v8.500H8.500l-3 2.700V12H3z"/>'), answered: SVG('<path d="M3 3.500h12v8.500H8.500l-3 2.700V12H3z"/><path d="m6.500 7.800 1.800 1.700 3.200-3.300"/>'),
  got: SVG('<path d="m3.500 9.500 3.700 3.700 7.300-8"/>'), ai: SVG('<path d="M9 2.500 10.600 7.400 15.500 9l-4.900 1.600L9 15.500 7.400 10.600 2.500 9l4.900-1.600z"/>'), del: SVG('<path d="m5 5 8 8M13 5l-8 8"/>') };
const icb = (attr, ic, name) => '<button class="ib" ' + attr + ' title="' + name + '" aria-label="' + name + '">' + ic + '</button>';
let acAt = null; const acText = JSON.parse(lsGet('nb.ac') || '{}'), acKeep = () => lsSet('nb.ac', Object.keys(acText).length ? JSON.stringify(acText) : ''); // the one being closed, and what is typed there
function openThreads() { const lost = [], asked = []; for (const b of ordered()) for (const c of b.comments || []) if (!c.resolved) { if (c.lost) lost.push([b, c]); else if (H.Ask.isThread(c)) asked.push([b, c]); } return lost.concat(asked); }
const cutText = (s, n) => { let o = ''; for (const w of String(s).match(/\$\$[^$]+\$\$|[^\s$]*\$[^$]+\$[^\s$]*|\S+/g) || []) { if (o.length > n) return o + '…'; o += (o && ' ') + w; } return o; }; // (never through a formula)
function acRow([b, c]) {
  const t = H.Ask.turns(c), l = t[t.length - 1], done = l && !l.me && !l.bad, mode = c.mode && H.Ask.MODES[c.mode], here = String(b.title || b.text || '').split('\n').find(x => x.trim()) || '',
    q = c.lost ? c.quote || c.text : (c.text || '').trim().split(/\s+/).length > 2 ? c.text : c.quote || here || c.text || (mode && mode.label); // (“why?” alone does not say which place)
  const body = acAt === c.id ? '<textarea data-acline="1" rows="2" aria-label="In your own words" placeholder="In your own words">' + esc(acText[c.id] || '') + '</textarea><div class="qrow"><button class="btn go" data-ac="save" title="Add to Recall">Add</button><button class="lnk muted" data-ac="skip" title="Close without a line">Skip</button></div>' : '';
  const kind = (c.lost ? 'Lost here' : 'You asked') + (done ? ' · answered' : ''), btns = acAt === c.id ? '' : '<span class="acb">' + (done ? '' : icb('data-ac="explain"', PIC.ai, c.lost && !t.length ? 'Explain' : 'Ask again')) + icb('data-ac="got"', PIC.got, 'Got it') + '</span>';
  return '<div class="ac" data-acid="' + esc(c.id) + '" data-acb="' + esc(b.id) + '"><div class="acl"><span class="ack' + (c.lost ? ' lost' : '') + '" role="img" aria-label="' + kind + '" title="' + kind + '">' + (done ? PIC.answered : c.lost ? PIC.lost : PIC.asked) + '</span><div class="acq" role="button" tabindex="0" data-ac="show" title="Show in notes">' + inlineHtml(cutText(String(q || here || 'This block').replace(/==(\{[a-z]+\})?|\?\?/g, ''), 200)) + '</div>' + btns + '</div>' + body + '</div>';
}
function acClose(b, c) {
  const doc = state.docId, set = v => { const bb = state.docId === doc && state.blocks.get(b.id), cc = bb && (bb.comments || []).find(x => x.id === c.id); if (!cc) return; cc.resolved = v; Store.saveBlock(doc, bb, 0); refreshCmtCards(bb); renderNoteSide(); };
  acAt = null; set(true); return () => set(false);
}
function acClick(e) {
  const k = e.target.closest('[data-ac]'), row = k && k.closest('.ac'); if (!row) return false; const b = state.blocks.get(row.dataset.acb), c = b && (b.comments || []).find(x => x.id === row.dataset.acid); if (!c) return true;
  const to = k.dataset.ac;
  if (to === 'got') { acAt = c.id; renderNoteSide(); const ta = $('noteBody').querySelector('[data-acline]'); if (ta) ta.focus(); }
  else if (to === 'show') { jumpTo(b.id, true); $('side').classList.remove('open'); H.openCmt(c.id); }
  else if (to === 'explain') { jumpTo(b.id, true); $('side').classList.remove('open'); const w = H.Ask.waiting(c)[0]; H.Ask.askIn(H.Ask.onBlock(b.id, c.id), '', w ? '' : 'explain'); H.openCmt(c.id); }
  else if (to === 'skip') { delete acText[c.id]; acKeep(); toast('Done with that one', 'Undo', acClose(b, c)); }
  else if (to === 'save') { const v = (acText[c.id] || '').trim(), ta = row.querySelector('textarea'); if (!v) { ta.focus(); return true; } delete acText[c.id]; acKeep(); acClose(b, c); window.RecallView.addLine(state.docId, b.id, v, { mine: true }); }
  return true;
}
document.addEventListener('ask:change', () => renderNoteSide());
function renderNoteSide() {
  const host = $('noteBody'); const marks = collectMarks(), todo = openThreads(); const open = marks.filter(x => !x.m.done).length + todo.length;
  $('qCount').hidden = !open; $('qCount').textContent = open;
  if (state.side === 'outline') {
    const items = ordered().filter(b => /^h[123]$/.test(b.type) || (b.type === 'box' && OL_STMT[b.kind]));
    const line = t => String(t || '').replace(/@\[[^\]]+\]/g, '').replace(/\\displaystyle\b\s*/g, '').split(/\n/).find(x => x.trim()) || ''; // first line, math and formatting rendered (ellipsis by CSS)
    const ae = document.activeElement, had = ae && host.contains(ae) && ae.dataset.jump, y = host.scrollTop; let sec = '';
    // every heading, and under the one you are in its statements (olHere shows and hides them; a note with no headings lists them all)
    const h = items.length ? '<div class="ol">' + items.map(b => {
      const n = state.nums[b.id] || {}, h = /^h/.test(b.type); if (h) sec = b.id;
      const em = h ? n.num || '' : String(n.label || KINDS[b.kind].label).replace(/^[A-Za-z]+/, OL_STMT[b.kind]);
      return '<a class="' + (h ? b.type : 'bx') + '" data-jump="' + b.id + '" data-osec="' + sec + '" role="link" tabindex="-1"><em>' + esc(em) + '</em><span class="olt">' + (olHtml(line(h ? b.text : b.title || b.text)) || (h ? 'Heading' : '')) + '</span></a>';
    }).join('') + '</div>' : '<div class="empty olpic" role="img" aria-label="No headings yet"><i></i><i></i><i></i></div>';
    if (host._h !== h) { host._h = h; host._doc = state.docId; patchHtml(host, h); olRoom(); } // (typing in the notes leaves the outline as it is)
    host.scrollTop = y; if (had && !host.contains(document.activeElement)) { const x = host.querySelector('[data-jump="' + CSS.escape(had) + '"]'); if (x) { x.hidden = false; x.focus({ preventScroll: true }); } }
    olHere(); return;
  }
  if (host.contains(document.activeElement) && document.activeElement.matches('[data-mnote],[data-acline]') && !(document.activeElement.matches('[data-acline]') && !todo.some(x => x[1].id === acAt))) return; // an answer is being typed there
  const f = state.markFilter !== 'all' && !marks.some(x => x.k === state.markFilter) ? 'all' : state.markFilter;
  const shown = marks.filter(x => (f === 'all' || x.k === f) && (state.showDone || !x.m.done));
  const kinds = Object.keys(MARKS).filter(k => marks.some(x => x.k === k));
  let h = todo.length ? '<div class="aclist">' + todo.map(acRow).join('') + '</div>' : ''; if (todo.length && marks.length) h += '<div class="ach"></div>';
  h += kinds.length > 1 ? '<div class="chips">' + [['all', 'All']].concat(kinds.map(k => [k, MARKS[k].label])).map(([k, l]) => '<button data-mf="' + k + '" aria-pressed="' + (f === k) + '">' + esc(l) + ' ' + marks.filter(x => (k === 'all' || x.k === k) && !x.m.done).length + '</button>').join('') + '</div>' : '';
  if (marks.some(x => x.m.done)) h += '<label class="hint showdone"><input type="checkbox" id="showDone"' + (state.showDone ? ' checked' : '') + '> Show done</label>';
  h += shown.length ? '<div class="mlist">' + shown.map(x => {
    const snip = x.inline || plain(x.b.title ? x.b.title + ': ' + (x.b.text || '') : x.b.text || (state.nums[x.b.id] || {}).label || '');
    const key = x.key || x.k;
    return '<div class="mi' + (x.m.done ? ' done' : '') + '" data-mb="' + x.b.id + '" data-mk="' + esc(key) + '" data-inline="' + (x.key ? 1 : 0) + '"><input type="checkbox" data-mdone="1"' + (x.m.done ? ' checked' : '') + ' aria-label="Done" title="Done"><div class="mt"><span class="mk m-' + x.k + '" style="cursor:default">' + esc(MARKS[x.k].label) + '</span> <span class="hint">' + esc(x.b.kind === 'ask' || /^[“"]/.test((state.nums[x.b.id] || {}).label || '') ? '' : (state.nums[x.b.id] || {}).label || '') + '</span><div class="snip" data-mjump="1" role="button" tabindex="0" title="Show in notes">' + inlineHtml(snip.slice(0, 160) || '…') + '</div>' +
      '<textarea data-mnote="1" rows="1" placeholder="' + (x.k === 'ask' ? 'The answer' : 'Note') + '">' + esc(x.m.note || '') + '</textarea>' + (x.m.ai ? '<div class="maians view"><b class="maih">Claude</b> ' + claudeHtml(x.m.ai) + '</div>' : '') + '</div><span class="acb">' + (x.k === 'ask' || x.k === 'check' || x.k === 'error' ? icb('data-mai="1"', PIC.ai, 'Ask Claude') : '') + (!x.key && !x.box ? icb('data-mrm="1"', PIC.del, 'Remove') : '') + '</span></div>';
  }).join('') + '</div>' : todo.length ? '' : '<div class="empty acdone" role="img" aria-label="Nothing left to sort out" title="Nothing left to sort out">' + SVG('<circle cx="9" cy="9" r="7"/><path d="m5.800 9.300 2.200 2.200 4.300-4.700"/>', 34) + '</div>';
  if (host._h !== h) { const y = host.scrollTop; host._h = h; host.innerHTML = h; host.scrollTop = y; } $('sideNote').style.removeProperty('--olh');
}
// the outline keeps the height its longest section needs, so the notes list above it doesn't move as you read from one section to the next
function olRoom() {
  const as = [...$('noteBody').querySelectorAll('.ol a[data-jump]')], hid = as.filter(a => a.hidden), sec = {}; hid.forEach(a => { a.hidden = false; });
  let h = 0, m = 0; for (const a of as) if (a.matches('.bx')) m = Math.max(m, sec[a.dataset.osec] = (sec[a.dataset.osec] || 0) + a.offsetHeight); else h += a.offsetHeight; hid.forEach(a => { a.hidden = true; });
  if (h) $('sideNote').style.setProperty('--olh', Math.ceil(h + m) + 'px'); else $('sideNote').style.removeProperty('--olh');
}
// a course's PDF readings in the left list, under its notes (user, Nov 12: "readings should show up in the left panel too");
// the lists are read once per course and kept here (Panel.saveReadings refreshes them)
const SideReads = {
  m: new Map(), busy: new Set(),
  get(g) {
    const key = H.Panel.slug(g === 'No course' ? '' : g);
    if (H.Panel._loaded === key && H.Panel._readsOk) return H.Panel.readings;
    if (this.m.has(key)) return this.m.get(key);
    if (!this.busy.has(key)) { this.busy.add(key);
      let sync = true; (async () => { let rs = [];
        try { if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); rs = (d.exists && plainData(d).readings) || []; } else rs = JSON.parse(lsGet('nb.read.' + key) || '[]'); } catch (e) {}
        this.m.set(key, rs); this.busy.delete(key); if (rs.length && !sync) setTimeout(renderSide, 0); })(); sync = false; } // (read at once in this browser: no second render)
    return this.m.get(key) || [];
  },
  set(key, rs) { this.m.set(key, rs); renderSide(); }
};
// does any reading of course g match the search q? (decides whether a course with no matching notes is listed while searching)
function sideReadMatch(g, q) { return SideReads.get(g).some(r => r.kind !== 'link' && fold(r.title).includes(q)); }
// a selector that finds the same row / header again after the list is redrawn (keeps keyboard focus)
function sideKey(el) {
  const E = v => '"' + CSS.escape(v) + '"';
  if (el.matches('.shead')) return '.shead[data-course=' + E(el.dataset.course) + '][data-sec=' + E(el.dataset.sec) + ']';
  if (el.matches('.fhead')) return '.fhead[data-course=' + E(el.dataset.course) + ']';
  if (el.matches('[data-open]')) return '[data-open=' + E(el.dataset.open) + ']';
  if (el.matches('[data-sread]')) return '[data-sread=' + E(el.dataset.sread) + ']';
  if (el.matches('[data-restore]')) return '[data-restore=' + E(el.dataset.restore) + ']';
  return null;
}
// outline entries: the block's first line with its math rendered (cached — the list redraws often)
const OLC = new Map();
function olHtml(t, math) {
  if (!t) return ''; const k = (math ? '$' : '') + t; let h = OLC.get(k);
  if (h == null) { try { h = math ? km(t, false) : inlineHtml(t); } catch (e) { h = esc(t); } if (OLC.size > 400) OLC.clear(); OLC.set(k, h); }
  return h;
}
// a note just opened: its row is brought into view (the list gets shorter as the outline under it fills)
let sideFor = null, sideAt = 0;
function sideCur() {
  if (sideFor !== state.docId) { sideFor = state.docId; sideAt = Date.now(); } if (Date.now() - sideAt > 2500) return;
  const host = $('sideBody'), row = host.querySelector('.docrow[aria-current="true"]'); if (!row) return; const a = row.getBoundingClientRect(), h = host.getBoundingClientRect();
  if (a.top < h.top || a.bottom > h.bottom) host.scrollTop += a.top - h.top - Math.max(0, (h.height - a.height) / 2);
}
if (window.ResizeObserver) new ResizeObserver(sideCur).observe($('sideBody'));
for (const ev of ['wheel', 'touchmove', 'keydown']) $('sideBody').addEventListener(ev, () => { sideAt = 0; }, { passive: true }); // (once you scroll the list yourself, it stays where you put it)
// "you are here": the outline entry for the part of the note at the top of the screen
const OL_STMT = { def: 'Def', thm: 'Thm', prop: 'Prop', lem: 'Lemma', cor: 'Cor', claim: 'Claim' };
let olPin = null, olGo = 0; // the entry just chosen: it is "here" (wherever on the screen the jump put it) until you scroll on yourself
for (const ev of ['wheel', 'touchmove', 'keydown', 'mousedown']) $('scroll').addEventListener(ev, () => { olPin = null; }, { passive: true });
$('noteBody').addEventListener('focusout', () => setTimeout(olHere, 0));
function olHere() {
  if (state.side !== 'outline') return; const host = $('noteBody'), sc = $('scroll'); if (!host || !sc) return;
  const as = [...host.querySelectorAll('.ol a[data-jump]')]; if (!as.length) return;
  const top = sc.getBoundingClientRect().top + 90; let cur = null;
  for (const a of as) { const el = $('b-' + a.dataset.jump); if (!el) continue; if (el.getBoundingClientRect().top <= top) cur = a; else break; }
  if (olPin) { const el = $('b-' + olPin), a = as.find(x => x.dataset.jump === olPin), q = el && el.getBoundingClientRect(); if (a && q && (Date.now() - olGo < 1200 || (q.bottom > top - 90 && q.top < innerHeight))) cur = a; else olPin = null; }
  cur = cur || as[0]; const ae = document.activeElement, foc = host.contains(ae) && ae.matches(':focus-visible') ? ae.dataset.osec : null, one = !as.some(a => !a.matches('.bx')); // one: no headings
  as.forEach(a => { const o = a.dataset.osec, s = !a.matches('.bx'); a.hidden = !s && !one && o !== cur.dataset.osec && o !== foc; if (s) a.classList.toggle('open', o === cur.dataset.osec); a.tabIndex = a === cur || a === ae ? 0 : -1; });
  if (host._here !== cur.dataset.jump) { host._here = cur.dataset.jump; const r = cur.getBoundingClientRect(), hr = host.getBoundingClientRect(); if (r.top < hr.top || r.bottom > hr.bottom) host.scrollTop += r.top - hr.top - hr.height / 3; } // the list follows the page
  as.forEach(a => { const on = a === cur; a.classList.toggle('here', on); if (on) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current'); });
}
{ let raf = 0; $('scroll').addEventListener('scroll', () => { if (state.side !== 'outline' || raf) return; raf = requestAnimationFrame(() => { raf = 0; olHere(); }); }, { passive: true }); }
function sideReadRows(g, q) {
  const rs = SideReads.get(g).filter(r => r.kind !== 'link' && (!q || fold(r.title).includes(q))); if (!rs.length) return '';
  const cur = H.Panel.reader && H.Panel.reader.r && H.Panel.reader.r.id;
  return rs.map(r => '<div class="docrow rdrow" data-read="' + esc(r.id) + '"' + (r.id === cur ? ' aria-current="true"' : '') + '><button class="docitem" data-sread="' + esc(r.id) + '" data-scourse="' + esc(g) + '" title="Open “' + esc(r.title) + '” in the reader"><b>' + esc(r.title || 'Reading') + '</b><span>PDF' + (r.pages ? ' · ' + r.pages + ' p.' : '') + '</span></button><button class="more" data-srm="' + esc(r.id) + '" data-scourse="' + esc(g) + '" aria-label="Reading options">⋯</button></div>').join('');
}
async function changeSideReadings(g, change) {
  const c = g === 'No course' ? '' : g, key = H.Panel.slug(c); let old = null, rs = null;
  try {
    if (Store.mode === 'db') { const d = await Store.db.doc('courses/' + key).get(); old = d.exists ? plainData(d) : null; rs = (old && old.readings) || []; }
    else rs = JSON.parse(lsGet('nb.read.' + key) || '[]');
  } catch (e) { toast('Couldn’t change the readings just now (' + ((e && e.code) || 'offline') + '). Try again.'); return false; }
  const live = H.Panel._loaded === key && H.Panel._readsOk; if (live) rs = H.Panel.readings; // the panel's copy is the newest
  const next = change(rs.slice()); if (!next) return false;
  if (live) H.Panel.readings = next; SideReads.set(key, next);
  if (Store.mode === 'db') Store.write('course:' + key, () => Store.db.doc('courses/' + key).set(Object.assign({}, old || {}, { name: (old && old.name) || c, readings: next, updated: now() })));
  else { lsSet('nb.read.' + key, JSON.stringify(next)); setSave('ok'); }
  if (live) H.Panel.render();
  return true;
}
function sideReadingMenu(btn) { // (the ⋯ of a reading, in the left list and in the Reading tab)
  const g = btn.dataset.scourse, id = btn.dataset.srm, r = SideReads.get(g).find(x => x.id === id); if (!r) return; const pdf = r.kind !== 'link' && !r.missing;
  const row = btn.closest('.docrow,.ritem'), item = row && row.querySelector('.docitem'), open = H.Panel.reader && H.Panel.reader.r.id === id;
  openMenu(btn, [
    ...(pdf ? [{ html: 'Open beside my notes', fn: () => H.Panel.openReading(g, id, true) }, { html: 'Open in the main area', fn: () => H.Panel.openReading(g, id) }, { html: 'Make typed notes from it…', fn: () => H.convertReading(r) }] : []),
    { html: 'Rename', fn: () => item && inlineInput(item, r.title || '', v => { changeSideReadings(g, rs => rs.map(x => x.id === id ? Object.assign({}, x, { title: v, file: x.file || x.title }) : x)); if (open) { H.Panel.reader.r.title = H.Panel.reader.title = v; H.Panel.renderReader(); H.Panel.head(); } }) },
    { sep: 1 }, { html: 'Remove', danger: 1, fn: () => H.Panel.removeReading(g, id) }
  ]);
}
$('sideBody').addEventListener('click', e => { const sm = e.target.closest && e.target.closest('[data-srm]'); if (sm) { e.preventDefault(); e.stopImmediatePropagation(); sideReadingMenu(sm); return; }
  const t = e.target.closest && e.target.closest('[data-sread]');
  if (!t) { const o = e.target.closest && e.target.closest('[data-open]'); if (o && H.Panel.page && !(e.metaKey || e.ctrlKey || e.shiftKey)) H.Panel.closeReader(); return; } // a note: back from the reading to it
  e.preventDefault(); e.stopImmediatePropagation(); H.Panel.openReading(t.dataset.scourse, t.dataset.sread); }, true);
const DTF = {}; const dtf = (k, o) => DTF[k] || (DTF[k] = new Intl.DateTimeFormat(undefined, o)); // perf: one formatter each, not one per call
function fmtShort(s) { if (!s) return ''; const d = new Date(s), n = new Date(); if (isNaN(d)) return 'Invalid Date'; return (d.toDateString() === n.toDateString() ? dtf('t', { hour: 'numeric', minute: '2-digit' }) : d.getFullYear() === n.getFullYear() ? dtf('md', { month: 'short', day: 'numeric' }) : dtf('mdy', { month: 'short', day: 'numeric', year: '2-digit' })).format(d); }
function fmtDate(s) { if (!s) return ''; const d = new Date(s); if (isNaN(d)) return 'Invalid Date, Invalid Date'; return dtf('md', { month: 'short', day: 'numeric' }).format(d) + ', ' + dtf('t', { hour: 'numeric', minute: '2-digit' }).format(d); }
function inlineInput(anchor, value, cb) {
  const inp = document.createElement('input'); inp.className = 'inlinein'; inp.value = value || '';
  anchor.replaceWith(inp); inp.focus(); inp.select(); inp.scrollLeft = 0;
  let done = false; const fin = (ok) => { if (done) return; done = true; const v = inp.value.trim(); inp.remove(); if (ok && v) cb(v); renderSide(); };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') fin(true); if (e.key === 'Escape') fin(false); });
  inp.addEventListener('blur', () => fin(true));
}
// bulk moves for several selected notes
// where notes can go: another course, or a section of the one they are in
function moveTo(docs, c, sec) {
  const put = L => { const ds = []; for (const [id, c, s] of L) { const d = state.docs.get(id); if (!d) continue; d.course = c; if (s) d.section = s; else delete d.section; if (id === state.docId) $('dcourse').value = c; ds.push(d); } Store.saveDocs(ds); renderSide(); H.Panel.onDocChange(); };
  const was = docs.map(d => [d.id, d.course || '', d.section]), t = docs[0].title || 'Untitled'; state.sideSel.clear(); put(docs.map(d => [d.id, c, sec]));
  toast('Moved ' + (docs.length > 1 ? docs.length + ' notes' : (splitTitle(t) || { name: t }).name) + ' to ' + (sec || c || 'No course'), 'Undo', () => put(was));
}
function moveItems(docs, row) {
  const course = docs[0].course || '', same = docs.every(d => (d.course || '') === course);
  const go = (c, sec) => moveTo(docs, c, sec);
  const ask = cb => { const it = row && row.isConnected && row.querySelector('.docitem'), slot = it || $('sideBody').insertBefore(document.createElement('span'), $('sideBody').firstChild); inlineInput(slot, '', cb); };
  const others = sortCourses(courseNames().filter(c => !same || c !== course)), secs = same ? sectionNames(course).filter(x => !docs.every(d => d.section === x)) : [];
  return (others.length ? [{ head: 'Course' }] : []).concat(others.map(c => ({ html: esc(c), fn: () => go(c, '') })),
    same && !course ? [] : [{ html: 'No course', fn: () => go('', '') }], [{ html: 'New course…', fn: () => ask(v => go(v, '')) }],
    same ? [{ head: 'Section' }].concat(secs.map(x => ({ html: esc(x), fn: () => go(course, x) })), docs.some(d => d.section) ? [{ html: 'No section', fn: () => go(course, '') }] : [], [{ html: 'New section…', fn: () => ask(v => go(course, v)) }]) : []);
}
// folding near the end of the list: the header you pressed stays under the pointer (room is kept below until you scroll up)
function foldHere(sel) {
  const host = $('sideBody'), y = () => { const x = host.querySelector(sel); return x ? x.getBoundingClientRect().top : null; }, y0 = y(); renderSide(); if (y0 == null) return;
  const y1 = y(); if (y1 == null || Math.abs(y1 - y0) < 1) return; host.style.setProperty('--room', Math.ceil((parseFloat(host.style.getPropertyValue('--room')) || 0) + y1 - y0) + 'px'); host.scrollTop += y1 - y0;
}
$('sideBody').addEventListener('scroll', () => { const h = $('sideBody'), p = parseFloat(h.style.getPropertyValue('--room')) || 0; if (p && h.scrollHeight - p >= h.scrollTop + h.clientHeight) h.style.removeProperty('--room'); }, { passive: true });
$('sideBody').addEventListener('click', e => {
  const t = e.target;
  const ss = t.closest('[data-ss]');
  if (ss) { const k = ss.dataset.ss; if (k === 'clear') { state.sideSel.clear(); renderSide(); } else if (k === 'move') openMenu(ss, moveItems([...state.sideSel].map(id => state.docs.get(id)).filter(Boolean))); else if (k === 'trash') { const ids = [...state.sideSel]; state.sideSel.clear(); trashDocs(ids); } return; }
  const rowSel = t.closest('.docrow[data-doc] [data-open]');
  if (rowSel && (e.ctrlKey || e.metaKey || e.shiftKey)) { // Ctrl/⌘-click toggles a note; Shift-click selects a range
    e.preventDefault(); const id = rowSel.dataset.open; const SS = state.sideSel;
    if (!SS.size && e.shiftKey && state.docId && state.docId !== id) { SS.add(state.docId); if (!state.sideAnchor) state.sideAnchor = state.docId; } // Shift-click: a range from the note you're in
    if (e.shiftKey && state.sideAnchor) {
      const rows = [...$('sideBody').querySelectorAll('.docrow[data-doc] [data-open]')].map(x => x.dataset.open); const a = rows.indexOf(state.sideAnchor), b = rows.indexOf(id);
      if (a >= 0 && b >= 0) { if (!(e.ctrlKey || e.metaKey)) SS.clear(); for (let i = Math.min(a, b); i <= Math.max(a, b); i++) SS.add(rows[i]); } else SS.add(id);
    } else { if (SS.has(id)) SS.delete(id); else SS.add(id); state.sideAnchor = id; }
    renderSide(); return;
  }
  if (rowSel && state.sideSel.size) { state.sideSel.clear(); state.sideAnchor = rowSel.dataset.open; } else if (rowSel) state.sideAnchor = rowSel.dataset.open;
  const f1 = t.closest('[data-first]'); if (f1) { newDoc(f1.dataset.first === 'No course' ? '' : f1.dataset.first, { section: f1.dataset.sec || '' }); return; }
  if (t.closest('#emptyTrash')) { const tr = [...state.docs.values()].filter(d => d.trashed && !d.folder); toast('Delete ' + tr.length + ' note' + (tr.length > 1 ? 's' : '') + ' forever?', 'Delete', () => tr.forEach(d => purgeDoc(d.id))); return; }
  const op = t.closest('[data-open]'); if (op) { const m = state.docs.get(state.docId), g = m && (m.course || 'No course'); if (g && !$('docSearch').value.trim()) { keptOpen.add(g); if (m.section) keptOpen.add('§' + g + '/' + m.section); } openDoc(op.dataset.open); return; }
  const rs = t.closest('[data-restore]'); if (rs) { restoreDoc(rs.dataset.restore); return; }
  const pg = t.closest('[data-purge]'); if (pg) { const m = state.docs.get(pg.dataset.purge); toast('Delete “' + ((m && m.title) || 'Untitled') + '” forever?', 'Delete', () => purgeDoc(pg.dataset.purge)); return; }
  const dm = t.closest('[data-dm]');
  if (dm && state.sideSel.size > 1 && state.sideSel.has(dm.dataset.dm)) { openMenu(dm, moveItems([...state.sideSel].map(id => state.docs.get(id)).filter(Boolean))); return; }
  if (dm) {
    const id = dm.dataset.dm, m = state.docs.get(id), row = dm.closest('.docrow');
    openMenu(dm, [
      { html: 'Rename', fn: () => inlineInput(row.querySelector('.docitem'), m.title, v => { m.title = v; Store.saveDoc(m); if (id === state.docId) $('dtitle').value = v; }) },
      { html: 'Move to', sub: () => moveItems([m], row) },
      { html: 'Duplicate', fn: () => duplicateDoc(id) },
      { html: 'Open beside', fn: () => H.SideNote.show(id) }]
      .concat(m.kind === 'ink' ? [{ html: 'Convert to typed notes', fn: () => { if (state.docId !== id) openDoc(id); setTimeout(convertInkDoc, 400); } }] : [],
        m.typed && state.docs.get(m.typed) ? [{ html: 'Open typed version', fn: () => openDoc(m.typed) }] : m.from && state.docs.get(m.from) ? [{ html: 'Open handwritten original', fn: () => openDoc(m.from) }] : [],
        [{ sep: 1 }, { html: 'Move to Trash', danger: 1, fn: () => trashDoc(id) }]));
    return;
  }
  const sh = t.closest('.shead');
  if (sh) {
    const g = sh.dataset.course, sname = sh.dataset.sec, course = g === 'No course' ? '' : g; const sa = t.closest('[data-sa]');
    const inSec = () => liveDocs().filter(d => (d.course || 'No course') === g && d.section === sname);
    if (sa && sa.dataset.sa === 'new') { newDoc(course, { section: sname }); return; }
    if (sa && sa.dataset.sa === 'menu') {
      openMenu(sa, [{ html: 'Rename', fn: () => inlineInput(sh.querySelector('b'), sname, v => { const ds = [...state.docs.values()].filter(d => (d.course || 'No course') === g && d.section === sname); ds.forEach(d => { d.section = v; }); Store.saveDocs(ds); const k0 = '§' + g + '/' + sname; if (k0 in state.closed) { state.closed['§' + g + '/' + v] = state.closed[k0]; delete state.closed[k0]; lsSet('nb.closed', JSON.stringify(state.closed)); } }) },
        { html: 'New handwritten note', fn: () => newDoc(course, { section: sname, ink: true }) },
        { html: 'Ungroup<small>keeps the notes</small>', fn: () => { const ds = inSec(); ds.forEach(d => { delete d.section; }); Store.saveDocs(ds); dropFolders(course, sname); renderSide(); } }, { sep: 1 },
        inSec().length ? { html: 'Move section to Trash', danger: 1, fn: () => { const ds = inSec(); toast('Move ' + ds.length + ' note' + (ds.length > 1 ? 's' : '') + ' in “' + sname + '” to Trash?', 'Move', () => { trashDocs(ds.map(d => d.id)); dropFolders(course, sname); }); } }
          : { html: 'Remove section', danger: 1, fn: () => { dropFolders(course, sname); renderSide(); toast('Removed “' + sname + '”'); } }]);
      return;
    }
    state.closed['§' + g + '/' + sname] = !sh.classList.contains('closed'); lsSet('nb.closed', JSON.stringify(state.closed)); foldHere(sideKey(sh)); return;
  }
  const fh = t.closest('.fhead');
  if (fh) {
    const g = fh.dataset.course; const fa = t.closest('[data-fa]');
    if (fa && fa.dataset.fa === 'new') { const last = liveDocs().filter(d => (d.course || 'No course') === g).sort((a, b) => (b.created || '').localeCompare(a.created || ''))[0]; newDoc(g === 'No course' ? '' : g, { section: (last && last.section) || '' }); return; }
    if (fa && fa.dataset.fa === 'menu') {
      const course = g === 'No course' ? '' : g, all = liveDocs().filter(d => (d.course || 'No course') === g);
      const names = sortCourses(courseNames()), at = names.indexOf(g);
      openMenu(fa, [{ html: 'Rename', fn: () => inlineInput(fh.querySelector('b'), g, v => renameCourse(g, v)) }, { html: 'New section', fn: () => inlineInput(fh.querySelector('b'), '', v => makeFolder(course, v)) },
        { html: 'Readings', fn: () => H.Panel.open('read', g) }]
        .concat(at > 0 ? [{ html: 'Move up', fn: () => moveCourse(g, -1) }] : [], at >= 0 && at < names.length - 1 ? [{ html: 'Move down', fn: () => moveCourse(g, 1) }] : [], [{ sep: 1 },
          all.length ? { html: 'Move all notes to Trash', danger: 1, fn: () => { const ds = liveDocs().filter(d => (d.course || 'No course') === g); toast('Move ' + ds.length + ' note' + (ds.length > 1 ? 's' : '') + ' to Trash?', 'Move', () => { trashDocs(ds.map(d => d.id)); dropFolders(course); }); } }
            : { html: 'Remove course', danger: 1, fn: () => { dropFolders(course); renderSide(); toast('Removed “' + g + '”'); } }]));
      return;
    }
    // a second click on the same course renames it (each click redraws the list, so the browser sees no double-click)
    const L = state.lastFold; state.lastFold = { g, t: Date.now() };
    if (L && L.g === g && Date.now() - L.t < 400 && g !== '__trash') { state.lastFold = null; state.closed[g] = !L.open; renderSide(); const el = $('sideBody').querySelector('.fhead[data-course="' + CSS.escape(g) + '"] b'); if (el) inlineInput(el, g === 'No course' ? '' : g, v => renameCourse(g, v)); return; }
    state.lastFold.open = !fh.classList.contains('closed'); state.closed[g] = !fh.classList.contains('closed'); lsSet('nb.closed', JSON.stringify(state.closed)); foldHere(sideKey(fh));
    if (g === '__trash' && !state.closed[g]) { const f = $('sideBody').querySelector('.folder.trash').getBoundingClientRect(), h = $('sideBody').getBoundingClientRect(); if (f.bottom > h.bottom) $('sideBody').scrollTop += Math.min(f.bottom - h.bottom, f.top - h.top); } // (the last row: what it opens would be out of sight)
    return;
  }
});
$('noteBody').addEventListener('click', e => {
  const t = e.target; if (acClick(e)) return;
  const j = t.closest('[data-jump]'); if (j) { olPin = j.dataset.jump; olGo = Date.now(); jumpTo(j.dataset.jump); olHere(); $('side').classList.remove('open'); return; }
  const mf = t.closest('[data-mf]'); if (mf) { state.markFilter = mf.dataset.mf; renderNoteSide(); return; }
  const mi = t.closest('.mi'); if (!mi) return;
  const b = state.blocks.get(mi.dataset.mb); if (!b) return;
  if (t.closest('[data-mjump]')) { jumpTo(b.id); $('side').classList.remove('open'); }
  if (t.closest('[data-mrm]')) { change('remove mark', [b.id], () => { delete b.marks[mi.dataset.mk]; Store.saveBlock(state.docId, b, 0); }); renderAll(); }
  if (t.closest('[data-mai]')) askMark(b, mi);
});
function markState(b, mi) {
  const key = mi.dataset.mk;
  if (mi.dataset.inline === '1') { b.qa = b.qa || {}; return (b.qa[key] = b.qa[key] || {}); }
  b.marks = b.marks || {}; return (b.marks[key] = b.marks[key] || {});
}
// the outline by keyboard: Tab to the place you are in, ↑/↓ to move, Enter to go there
$('noteBody').addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.acq[role=button],.snip[role=button]')) { e.preventDefault(); e.target.click(); return; }
  if (e.target.matches('[data-acline]')) { const row = e.target.closest('.ac'); if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); row.querySelector('[data-ac=save]').click(); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); acAt = null; e.target.blur(); renderNoteSide(); } return; }
  const a = e.target.closest('.ol a[data-jump]'); if (!a) return; const n = [...$('noteBody').querySelectorAll('.ol a[data-jump]')].filter(x => !x.hidden), i = n.indexOf(a);
  const to = { ArrowDown: n[i + 1], ArrowUp: n[i - 1], Home: n[0], End: n[n.length - 1] }[e.key];
  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); a.click(); }
  else if (/^(Arrow(Up|Down)|Home|End)$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); if (to) { to.focus({ preventScroll: true }); to.scrollIntoView({ block: 'nearest' }); olHere(); } }
});
$('noteBody').addEventListener('change', e => {
  if (e.target.id === 'showDone') { state.showDone = e.target.checked; renderNoteSide(); return; }
  const mi = e.target.closest('.mi'); if (!mi || !e.target.matches('[data-mdone]')) return;
  const b = state.blocks.get(mi.dataset.mb); change('mark done', [b.id], () => { markState(b, mi).done = e.target.checked; Store.saveBlock(state.docId, b, 0); }); renderAll();
});
$('noteBody').addEventListener('input', e => {
  if (e.target.matches('[data-acline]')) { if (e.target.value.trim()) acText[acAt] = e.target.value; else delete acText[acAt]; acKeep(); return; }
  const mi = e.target.closest('.mi'); if (!mi || !e.target.matches('[data-mnote]')) return;
  const b = state.blocks.get(mi.dataset.mb); markState(b, mi).note = e.target.value;
  Store.saveBlock(state.docId, b, 800); const el = $('b-' + b.id); if (el) el.querySelector('.slot').dataset.sig = '';
  clearTimeout(state.qaT); state.qaT = setTimeout(() => { if (b.id !== state.editing) renderBlock(b); }, 900);
});
// drag notes onto any part of a course or section; drag a course heading to reorder courses
{ const side = $('sideBody'), NOTE = 'text/x-nbdoc', CRS = 'text/x-nbcourse'; let crsOf = null; const clear = () => side.querySelectorAll('.drop').forEach(x => x.classList.remove('drop', 'crs', 'dn'));
  const spot = e => { const ty = [...e.dataTransfer.types], f = e.target.closest('.folder:not(.trash)'); return !f ? null : ty.includes(NOTE) ? e.target.closest('.sec') || f : ty.includes(CRS) ? f : null; };
  side.addEventListener('dragstart', e => {
    const r = e.target.closest('.docrow[draggable]'), fh = e.target.closest('.fhead[draggable]');
    if (r) e.dataTransfer.setData(NOTE, (state.sideSel.has(r.dataset.doc) ? [...state.sideSel] : [r.dataset.doc]).join(',')); else if (fh) e.dataTransfer.setData(CRS, fh.dataset.course); else return; crsOf = r ? null : fh.closest('.folder');
    e.dataTransfer.effectAllowed = 'move'; state.sideDrag = 1; // (saving in the background must not redraw the list under the pointer: that ends the drag)
  });
  side.addEventListener('dragover', e => { const f = spot(e); if (!f) return; e.preventDefault(); if (!f.classList.contains('drop')) { clear(); f.classList.add('drop'); if (crsOf) { f.classList.add('crs'); f.classList.toggle('dn', f.dataset.course !== 'No course' && !!(crsOf.compareDocumentPosition(f) & 4)); } } });
  side.addEventListener('dragleave', e => { if (!side.contains(e.relatedTarget)) clear(); });
  const over = () => { clear(); if (state.sideDrag) { state.sideDrag = 0; renderSide(); } }; document.addEventListener('dragend', over);
  side.addEventListener('drop', e => {
    const f = spot(e); state.sideDrag = 0; clear(); if (!f) { renderSide(); return; } e.preventDefault(); e.stopPropagation(); const c = f.dataset.course === 'No course' ? '' : f.dataset.course;
    const crs = e.dataTransfer.getData(CRS); if (crs) { if (crs !== f.dataset.course) moveCourse(crs, c); renderSide(); return; }
    const ds = e.dataTransfer.getData(NOTE).split(',').map(id => state.docs.get(id)).filter(d => d && ((d.course || '') !== c || (d.section || '') !== (f.dataset.sec || ''))); if (!ds.length) { renderSide(); return; }
    moveTo(ds, c, f.dataset.sec || '');
  }); }
// right-click a note or a course: its ⋯ menu
$('sideBody').addEventListener('contextmenu', e => { const r = e.target.closest('.docrow,.fhead,.shead'), m = r && !e.target.closest('input') && r.querySelector('.more,[data-fa="menu"],[data-sa="menu"]'); if (m) { e.preventDefault(); m.click(); } });
$('sideBtn').onclick = () => toggleSide();
document.addEventListener('keydown', e => { if (e.key === 'Escape' && state.sideSel.size && !document.querySelector('.menu,.modal')) { state.sideSel.clear(); renderSide(); } });

// ---------------------------------------------------------------- marks
function markItems(ids) {
  ids = ids && ids.length ? ids : (state.editing ? [state.editing] : selIds()); const first = state.blocks.get(ids[0]), cur = (first && first.marks) || {};
  return Object.entries(MARKS).map(([k, v]) => ({ html: esc(v.label) + '<small class="key">' + v.key + '</small>', on: !!cur[k], key: v.key, fn: () => toggleMark(ids, k) }));
}
function openMarkMenu(anchor, ids) {
  if (!(ids && ids.length) && !state.editing && !state.sel.size) { toast('Click a block (or select some) first'); return; }
  openMenu(anchor, markItems(ids));
}
function toggleMark(ids, k) {
  const on = !ids.every(id => { const b = state.blocks.get(id); return b && b.marks && b.marks[k]; });
  change(on ? 'mark ' + MARKS[k].label : 'unmark', ids, () => {
    for (const id of ids) { const b = state.blocks.get(id); if (!b) continue; b.marks = b.marks || {}; if (on) b.marks[k] = b.marks[k] || { t: now() }; else delete b.marks[k]; Store.saveBlock(state.docId, b, 0); }
  });
  renderAll(); toast((on ? 'Marked: ' : 'Removed: ') + MARKS[k].label);
}
function openMarkChip(chip, bid) {
  const b = state.blocks.get(bid); const k = chip.dataset.mk; const m = b.marks[k];
  openMenu(chip, [{ head: MARKS[k].label }, { html: m.done ? 'Mark as not done' : 'Mark as done', fn: () => { change('mark done', [bid], () => { m.done = !m.done; Store.saveBlock(state.docId, b, 0); }); renderAll(); } },
    { html: 'Add a note…', fn: () => { setSide('qs'); state.markFilter = k; renderSide(); $('side').classList.add('open'); const ta = document.querySelector('.mi[data-mb="' + bid + '"][data-mk="' + k + '"] textarea'); if (ta) ta.focus(); } },
    { html: 'Remove mark', fn: () => toggleMark([bid], k) }]);
}
// ---------------------------------------------------------------- search inside every note (sidebar search box)
// what is searched, and the words searched for, in one spelling: small letters, plain dashes and quotes, no accents, Greek letters by name
const GREEK = {}; 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigma sigma tau upsilon phi chi psi omega'.split(' ').forEach((w, i) => { GREEK[String.fromCharCode(945 + i)] = w; }); Object.assign(GREEK, { 'ϵ': 'epsilon', 'ϑ': 'theta', 'ϕ': 'phi', 'µ': 'mu' });
function fold(s) { s = String(s || '').toLowerCase(); return /[^\0-\x7f]/.test(s) ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[‐-―−]/g, '-').replace(/[‘’ʼ′]/g, "'").replace(/[“”]/g, '"').replace(/[α-ωϵϑϕµ]/g, c => GREEK[c]) : s; }
const Search = {
  idx: new Map(), timer: null, seq: 0, more: new Set(), moreQ: '',
  src(b) {
    const parts = [b.title || '', b.type === 'math' && b.text ? '$' + H.mathBlockTex(b.text).replace(/\s+/g, ' ') + '$' : b.text || '', b.type === 'table' ? rowsOf(b).map(r => r.join(' ')).join(' ') : '', b.img && b.img.cap || '', b.ink && b.ink.cap || '', b.ink && b.ink.text || '', (b.ink && b.ink.shapes || []).map(s => s.txt || '').join(' '), (b.comments || []).map(c => (c.text || '') + ' ' + (c.replies || []).map(r => r.text).join(' ')).join(' ')];
    if (b.type === 'box' && KINDS[b.kind]) parts.unshift(KINDS[b.kind].label);
    return parts.join(' ').replace(/@\[[^\]]+\]/g, ' ');
  },
  text(s) { return s.replace(/\\(?:mathcal|mathbb|mathrm|operatorname|text)\{([^}]*)\}/g, '$1').replace(/\\([a-zA-Z]+)/g, ' $1 ').replace(/[{}$*_=?`^]/g, ' ').replace(/\s+/g, ' ').trim(); },
  key(s) { return fold(this.text(s)).replace(/ -(?=\w)/g, '-'); },
  entry(b, label) { const s = this.src(b); return { id: b.id, s, f: this.key(s), label }; }, // s: as written, f: to look in (“$\sigma$-field” is sigma-field)
  async ensure() {
    for (const d of liveDocs()) {
      if (d.id === state.docId && state.loadedDoc) { this.idx.set(d.id, { updated: null, blocks: ordered().map(b => this.entry(b, (state.nums[b.id] || {}).label || '')) }); continue; }
      const c = this.idx.get(d.id); if (c && c.updated === d.updated && !Store.touched[d.id]) continue;
      try { const blocks = (await Store.blocksOf(d.id)).sort((a, b) => a.pos - b.pos); this.idx.set(d.id, { updated: d.updated, blocks: blocks.map(b => this.entry(b, '')) }); } catch (e) {}
    }
  },
  schedule(q) { clearTimeout(this.timer); this.timer = setTimeout(() => this.show(q), 180); },
  async show(q) {
    const my = ++this.seq; await this.ensure(); if (my !== this.seq) return;
    const host = $('ftsHits'); if (!host) return;
    const words = fold(q).split(/\s+/).filter(Boolean); const hits = [];
    for (const d of liveDocs()) {
      const e = this.idx.get(d.id); if (!e) continue;
      for (const b of e.blocks) if (words.every(w => b.f.includes(w))) hits.push({ d, b });
    }
    if (!hits.length) { host.innerHTML = '<div class="hint fts-none">Nothing inside your notes matches “' + esc(q) + '”.</div>'; return; }
    const mark = s => { // a word, with what was looked for marked in it (escaped piece by piece: "amp" or "lt" can't break the HTML)
      const low = fold(s), R = []; if (low.length !== s.length) return words.some(w => low.includes(w)) ? '<mark>' + esc(s) + '</mark>' : esc(s);
      for (const w of words) for (let k = low.indexOf(w); k >= 0; k = low.indexOf(w, k + w.length)) R.push([k, k + w.length]);
      R.sort((x, y) => x[0] - y[0]); let h = '', p = 0;
      for (const [x, y] of R) { if (y <= p) continue; const x0 = Math.max(x, p); h += esc(s.slice(p, x0)) + '<mark>' + esc(s.slice(x0, y)) + '</mark>'; p = y; }
      return h + esc(s.slice(p)); };
    // the words around the first one found; formulas are drawn, and never cut
    const snip = h => {
      const T = (h.b.s.match(/\$\$[^$]+\$\$|[^\s$]*\$[^$]+\$[^\s$]*|\S+/g) || []).map(t => { const m = /\$[^$]+\$/.test(t); return { t: m ? t.replace(/^[*_=]+|[*_=]+$/g, '').replace(/\$\$/g, '$') : t.replace(/[*`$]|==(\{\w+\})?|\?\?|^_+|_+$/g, ''), m, f: this.key(t) }; }).filter(x => x.t);
      let i = -1; for (const w of words) if (i < 0) i = T.findIndex(x => x.f.includes(w)); if (i >= 0 && !T[i].m) h.w = T[i].t.replace(/^\W+|\W+$/g, ''); i = Math.max(0, i);
      let a = i, e = i + 1; for (let n = 0; a > 0 && (n += T[a - 1].f.length + 1) < 40;) a--; for (let n = 0; e < T.length && (n += T[e].f.length + 1) < 80;) e++;
      return (a ? '… ' : '') + T.slice(a, e).map(x => { if (!x.m) return mark(x.t); const k = inlineHtml(x.t); return /katex-error/.test(k) ? mark(this.text(x.t)) : words.some(w => x.f.includes(w)) ? '<mark>' + k + '</mark>' : k; }).join(' ') + (e < T.length ? ' …' : ''); };
    // one heading for each note with its count, its first three places, and the rest on a press
    if (this.moreQ !== q) { this.moreQ = q; this.more.clear(); } const n = new Map(); for (const h of hits) n.set(h.d.id, (n.get(h.d.id) || 0) + 1); let at = '', k0 = 0;
    host.innerHTML = '<div class="fts-h">Inside notes · ' + hits.length + '</div>' + hits.map((h, k) => { const id = h.d.id, t = h.d.title || 'Untitled', N = n.get(id); let o = ''; if (id !== at) { at = id; k0 = k; o = '<div class="fts-d" title="' + esc(t) + '"><b>' + esc((h.d.course ? h.d.course + ' · ' : '') + (splitTitle(t) || { name: t }).name) + '</b><i>' + N + '</i></div>'; }
      if (k - k0 > 2 && N > 4 && !this.more.has(id)) return k - k0 === 3 ? '<button class="fts-hit fts-more" data-ftm="' + esc(id) + '" data-k="' + k + '">' + (N - 3) + ' more</button>' : '';
      return o + '<button class="fts-hit" data-fts="' + k + '">' + (h.b.label ? '<b>' + esc(h.b.label) + '</b>' : '') + '<span>' + snip(h) + '</span></button>'; }).join('');
    host._hits = hits; host._q = q;
  },
  async go(h, q) {
    if (state.docId !== h.d.id) openDoc(h.d.id);
    for (let i = 0; i < 40 && !state.blocks.has(h.b.id); i++) await new Promise(r => setTimeout(r, 75));
    if (!state.blocks.has(h.b.id)) return;
    jumpTo(h.b.id); $('side').classList.remove('open');
    setTimeout(() => { $('findIn').value = h.w || q.split(/\s+/)[0]; openFind(h.b.id); }, 120);
  }
};
// keyboard: ↓ from the search box into the list, ↑/↓ between rows and headers, ←/→ fold / unfold, Enter opens, Esc clears a selection
function sideNav() { return [...$('sideBody').querySelectorAll('.fhead,.shead,.docitem,.fts-hit')].filter(x => x.offsetParent !== null); }
$('docSearch').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { const n = sideNav(); const first = n.find(x => !x.matches('.fhead,.shead')) || n[0]; if (first) { e.preventDefault(); first.focus(); } }
  else if (e.key === 'Enter') { const n = sideNav().find(x => x.matches('[data-open],[data-sread],.fts-hit')); if (n && $('docSearch').value.trim()) { e.preventDefault(); n.click(); } }
});
$('sideBody').addEventListener('keydown', e => {
  const el = e.target; if (!el.matches || !el.matches('.fhead,.shead,.docitem,.fts-hit')) { if (e.key === 'Escape' && state.sideSel.size) { state.sideSel.clear(); renderSide(); } return; }
  const n = sideNav(), i = n.indexOf(el), head = el.matches('.fhead,.shead'), shut = head && el.classList.contains('closed');
  const go = x => { if (x) { e.preventDefault(); x.focus(); x.scrollIntoView({ block: 'nearest' }); } };
  if (e.key === 'ArrowDown') go(n[i + 1]);
  else if (e.key === 'ArrowUp') { if (i > 0) go(n[i - 1]); else { e.preventDefault(); $('docSearch').focus(); } }
  else if (e.key === 'Home') go(n[0]); else if (e.key === 'End') go(n[n.length - 1]);
  else if (head && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); el.click(); }
  else if (e.key === 'ArrowLeft') { if (head && !shut) { e.preventDefault(); el.click(); } else { const p = el.closest('.sec') && !el.matches('.shead') ? el.closest('.sec').querySelector('.shead') : el.closest('.folder') && el.closest('.folder').querySelector('.fhead'); if (p && p !== el) go(p); } }
  else if (e.key === 'ArrowRight') { if (head && shut) { e.preventDefault(); el.click(); } else if (head) go(n[i + 1]); }
  else if (e.key === 'Escape') { if (state.sideSel.size) { state.sideSel.clear(); renderSide(); } else $('docSearch').focus(); }
});
$('sideBody').addEventListener('click', e => { const m = e.target.closest('[data-ftm]'); if (m) { Search.more.add(m.dataset.ftm); Search.show($('ftsHits')._q).then(() => { const x = $('sideBody').querySelector('[data-fts="' + m.dataset.k + '"]'); if (x) x.focus({ preventScroll: true }); }); return; }
  const b = e.target.closest('[data-fts]'); if (!b) return; const host = $('ftsHits'); const h = host && host._hits && host._hits[+b.dataset.fts]; if (h) Search.go(h, host._q); }, true);
// collapse / show the notes list (button at the top left, or Ctrl+\)
function toggleSide() {
  if (getComputedStyle($('side')).position === 'fixed') { $('side').classList.toggle('open'); return; } // a drawer: a narrow window, or a medium one with a panel open (css/app.css)
  const hid = document.querySelector('.body').classList.toggle('sidehidden'); lsSet('nb.sidehidden', hid ? '1' : '0');
  $('sideBtn').setAttribute('aria-label', hid ? 'Show notes list' : 'Hide notes list'); $('sideBtn').title = (hid ? 'Show' : 'Hide') + ' notes list (' + (isMac ? '⌘' : 'Ctrl+') + '\\)';
  window.dispatchEvent(new Event('resize'));
}
if (lsGet('nb.sidehidden') === '1') { document.querySelector('.body').classList.add('sidehidden'); }
$('sideBtn').title = 'Hide / show notes list (' + (isMac ? '⌘' : 'Ctrl+') + '\\)';
document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === '\\') { e.preventDefault(); toggleSide(); } });
// ---------------------------------------------------------------- support blocks: kept, but shut out of the reading flow
// Proofs, examples, remarks, asides… are shut until asked for: neighbours share one row of named buttons, each opens its own block in place below the row.
// Headings, prose, equations and statements never fold. "Show details" under the title opens all of it; ⋯ menu → "Always keep open" is per block.
const Extras = {
  map: new Map(), st: new Map(), core: new Set(), fresh: new Set(), doc: null, // st: opened / shut by hand · core: seen as part of the flow · fresh: written in this session
  rx: /^[\s*_=]*\(\s*(not on the slides|steps not in the (official )?(sketch|slides)|not in the lecture)/i, // the marker that starts an addition
  secRx: /oral exam|exam practice|self-check|practice (questions|problems)|past exams?\b/i,
  kinds: new Set(['proof', 'sol', 'rmk', 'intu', 'motiv', 'ex', 'pencil', 'warn', 'fix', 'read', 'outline']),
  why(b) {
    if (b.extra === false) return ''; if (b.extra === true) return 'moved here by you';
    if (b.aside && b.aside.by === 'claude') return 'Claude aside';
    if ((b.type === 'box' && b.kind === 'outline') || (b.type === 'ink' && b.ink && /^Outline map/.test(b.ink.cap || ''))) return 'Claude outline';
    if (this.rx.test(String(b.text || '')) || this.rx.test(String(b.title || ''))) return 'not on the slides';
    return '';
  },
  proofName(b) { const m = b.type === 'p' && /^\s*([*_]+)?(Proof(?:[ ,(][^.:*_\n]{0,60})?)[*_]*\s*[.:]/.exec(b.text || ''); return m && (m[1] || /^Proof( of\b| \(|$)/.test(m[2])) ? m[2].trim() : ''; },
  support(b) {
    const w = this.why(b); if (w || b.extra === false) return w;
    if (b.type === 'box') return this.kinds.has(b.kind) ? 'kind' : '';
    if (this.proofName(b)) return 'kind';
    return b.aside && !/^h[123]$|^page$|^divider$/.test(b.type) ? 'kind' : '';
  },
  on() { return lsGet('nb.extras') !== 'show'; },
  words(t, n) { const w = plain(String(t || '').replace(this.rx, '').replace(/^[^\w$]+/, '')).split(/\s+/).filter(Boolean); return w.slice(0, n).join(' ') + (w.length > n ? '…' : ''); },
  // { k: 'Example 4', t: 'A singular MVN' }: what a button says
  name(b) {
    const n = state.nums[b.id] || {}, K = KINDS[b.kind] || {}, pf = this.proofName(b);
    if (pf) return { k: /\n\s*[*_]+Proof\b/.test(b.text) ? 'Proofs' : pf, t: '' };
    if (b.kind === 'proof' && /^of\b/i.test(b.title || '')) return { k: 'Proof ' + plain(b.title), t: '' };
    if (b.kind === 'read' && b.pg && b.text) return { k: '“' + this.words(b.text, 6) + '”', t: (/pp?\. [\d–]+$/.exec(b.title || '') || [''])[0] }; // quoted from a PDF
    if (b.type === 'box') return { k: ((K.num || K.own) && n.label) || K.label || 'Box', src: b.title && plain(b.title) !== K.label ? b.title : '', t: b.title && plain(b.title) !== K.label ? plain(b.title) : b.kind !== 'proof' ? this.words(String(b.text || '').trim().split('\n')[0], 6) : '' };
    if (/^h[123]$/.test(b.type)) return { k: plain(b.text), t: '' };
    if (b.type === 'widget') return { k: 'Interactive', t: this.words(b.ask, 6) };
    if (b.type === 'ink' || b.type === 'image') return { k: n.label || 'Figure', t: plain((b.ink || b.img || {}).cap || '') };
    return { k: b.type === 'math' ? n.label || 'Equation' : b.type === 'table' ? 'Table' : b.type === 'code' ? 'Code' : b.aside ? 'Aside' : 'Extra', t: b.type === 'p' ? this.words(b.text, 6) : '' };
  },
  compute(list) {
    if (this.doc !== state.docId) { this.doc = state.docId; this.st.clear(); this.core.clear(); this.fresh.clear(); }
    this.map = new Map(); this.line = null; this.any = false; if (state.view === 'results' || state.view === 'marked' || isInkDoc()) return;
    // 1. what each block is; a block that was in the flow and turns into support while you write stays there
    const L = []; let sec = null, S = { core: 0, all: 0 };
    for (const b of list) {
      if (viewHidden(b)) continue; const h = /^h([123])$/.exec(b.type);
      if (h) { const lv = +h[1]; if (sec && lv <= sec.lvl) sec = null; if (!sec && b.extra !== false && this.secRx.test(plain(b.text || ''))) sec = { lvl: lv, id: b.id }; }
      let w = b.extra === false ? '' : sec ? 'sec' : this.support(b);
      if (!w) this.core.add(b.id); else if (w !== 'sec' && b.extra !== true && this.core.has(b.id)) { this.core.delete(b.id); this.fresh.add(b.id); }
      if (w && w !== 'sec' && this.fresh.has(b.id)) w = '';
      if (h) S = { h: 1, core: 0, all: 0 };
      const full = !h && b.type !== 'divider' && !!(b.type !== 'p' || (b.text || '').trim()); if (full) { S.all++; if (!w) S.core++; }
      L.push({ b, w, S, sec, full });
    }
    // 2. never a page of rows: a note that is mostly support shows it, and so does a heading with nothing else under it (its first block, when there are many)
    const body = L.filter(x => x.full && x.w !== 'sec'), most = body.filter(x => x.w).length > body.length * 0.6;
    for (const x of L) { if (!x.w || x.w === 'sec' || x.b.extra === true) continue; if (most && x.w === 'kind') x.w = ''; else if (x.S.h && !x.S.core && (x.S.all < 3 || !x.S.kept)) { x.S.kept = 1; x.w = ''; } }
    // 3. a proof runs to its end sign, over the blocks between (a remark in the middle of it too)
    const isProof = b => !!this.proofName(b) || (b.type === 'box' && b.kind === 'proof'), END = window.NBTidy.END, stop = b => /^h[123]$|^page$|^divider$/.test(b.type) || isProof(b) || b.extra === false || (b.type === 'box' && !this.kinds.has(b.kind));
    for (let i = 0; i < L.length; i++) { const p = L[i]; if (!p.w || p.w === 'sec' || !isProof(p.b) || END.test(p.b.text || '')) continue;
      for (let j = i + 1; j < L.length && j <= i + 14 && !stop(L[j].b) && L[j].w !== 'sec'; j++) if (END.test(L[j].b.text || '')) { for (let k = i + 1; k <= j; k++) { L[k].w = 'kind'; L[k].with = p.b.id; } p.more = true; i = j; break; } }
    // the equations a plain "Proof. …:" runs into go with it
    for (let i = 0; i < L.length; i++) { const p = L[i]; if (!p.w || p.w === 'sec' || p.more || !(this.proofName(p.b) || (isProof(p.b) && /(?:[:,]|\b(?:so|hence|then|thus|is|that|have|get))\s*$/.test(p.b.text || '')))) continue; let q = p;
      while (L[i + 1] && !L[i + 1].w && L[i + 1].b.extra !== false && !this.fresh.has(L[i + 1].b.id) && ((L[i + 1].b.type === 'math' && !/[.!?∎□]\s*$/.test(q.b.text || '')) || (q.b.type === 'math' && L[i + 1].b.type === 'p' && /^[a-z(]/.test((L[i + 1].b.text || '').trim())))) { q = L[++i]; q.w = 'kind'; q.with = p.b.id; } }
    this.any = L.some(x => x.w); if (!this.on()) return;
    let g = null;
    for (const x of L) {
      if (!x.w) { g = null; continue; } const last = g && g.items[g.items.length - 1]; if (last && /^Proof/.test(last.k) && this.isOpen(last) && last.id !== (x.with || x.b.id)) g = null; // (what follows an open proof has its button under it)
      if (!g) g = { first: x.b.id, items: [], ids: [] };
      const key = x.w === 'sec' ? x.sec.id : x.with || x.b.id; let it = g.items[g.items.length - 1];
      if (!it || it.id !== key) { it = Object.assign({ id: key, ids: [], warn: x.w !== 'sec' && x.b.type === 'box' && (x.b.kind === 'warn' || x.b.kind === 'fix') }, this.name(x.b)); g.items.push(it); if (!it.t && g.items.some(o => o !== it && o.k === it.k && !o.t)) it.t = this.words(x.b.text, 5); }
      it.ids.push(x.b.id); g.ids.push(x.b.id); this.map.set(x.b.id, { g, it, i: g.ids.length - 1 });
    }
    // a proof of one line, alone in its row, is as short as its button: it is just shown, with its name in the same line
    this.line = new Set();
    for (const [id, x] of this.map) { const b = state.blocks.get(id), t = b.text || ''; if (x.g.ids.length === 1 && b.extra !== true && (b.kind === 'proof' || this.proofName(b)) && t.trim() && t.length < 70 && !/\n|\$\$/.test(t) && !(b.title || '')) { this.map.delete(id); if (b.kind === 'proof') this.line.add(id); } }
  },
  isOpen(it) { return !!this.st.get(it.id) || it.ids.includes(state.editing); },
  shut(b) { const x = b && this.map.get(b.id); return !!x && !this.isOpen(x.it); },
  cls(b) { const x = this.map.get(b.id); if (!x) return this.line && this.line.has(b.id) ? ' xf-line' : ''; return ' xf' + (x.i === 0 ? ' xf-first' : '') + (x.it.id === b.id && x.it.ids.length > 1 ? ' xf-more' : '') + (this.isOpen(x.it) ? ' xf-open' : ' xf-shut'); },
  bar(el, b) {
    const x = this.map.get(b.id); let bar = el.querySelector(':scope > .xfbar');
    if (!x || x.i !== 0) { if (bar) bar.remove(); return; }
    if (!bar) { bar = document.createElement('div'); bar.className = 'xfbar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', 'Details'); el.insertBefore(bar, el.firstChild); }
    const html = x.g.items.map(it => { const n = it.ids.reduce((k, id) => k + ((state.blocks.get(id) || {}).comments || []).filter(c => !c.resolved).length, 0), full = it.k + (it.t ? ' · ' + it.t : '') + (n ? ' (' + n + (n === 1 ? ' comment)' : ' comments)') : '');
      return '<button class="xfbtn' + (it.warn ? ' warn' : '') + '" data-xf="' + esc(it.id) + '" aria-expanded="' + this.isOpen(it) + '" aria-controls="' + esc(it.ids.map(i => 'b-' + i).join(' ')) + '" aria-label="' + esc(full) + '" title="' + esc(full) + '"><span class="xfk">' + esc(it.k) + '</span>' + (it.t ? '<span class="xft"> · ' + (it.src && it.src.includes('$') ? olHtml(it.src) : esc(it.t)) + '</span>' : '') + (n ? '<i class="xfn"></i>' : '') + '</button>'; }).join('');
    if (bar._h !== html) { bar._h = html; bar.innerHTML = html; }
  },
  click(e) {
    const x = e.target.closest('[data-xf]'); if (!x) return; e.stopPropagation(); const id = x.dataset.xf, m = this.map.get(id); if (!m) return;
    const open = this.isOpen(m.it); if (open && m.it.ids.includes(state.editing)) stopEdit();
    Place.hold(() => { this.st.set(id, !open); this.quiet = open; renderAll(); this.quiet = false; }, () => document.querySelector('[data-xf="' + CSS.escape(id) + '"]')); // the button stays under the pointer
    const n = document.querySelector('[data-xf="' + CSS.escape(id) + '"]'); if (n) n.focus({ preventScroll: true });
  },
  reveal(id) { const x = this.map.get(id); if (!x || this.quiet || this.st.get(x.it.id)) return false; this.st.set(x.it.id, true); renderAll(); return true; },
  // the next block up or down that can be seen (the caret never lands in a shut one)
  step(id, dir) { let i = state.order.indexOf(id) + dir; while (state.order[i] && this.shut(state.blocks.get(state.order[i]))) i += dir; return state.order[i]; },
  btn() { const x = $('xfAll'); if (!x) return; x.hidden = !this.any || !state.docId; x.textContent = this.on() ? 'Show details' : 'Hide details'; },
  toggleAll() { if (state.editing) stopEdit(); lsSet('nb.extras', this.on() ? 'show' : 'hide'); const q = $('xfAll').getBoundingClientRect(), S = $('scroll').getBoundingClientRect(); Place.hold(() => { this.st.clear(); this.fresh.clear(); this.core.clear(); renderAll(); }, q.bottom > S.top && q.top < S.bottom ? () => $('xfAll') : null); },
  menuItem(ids) {
    const bs = ids.map(id => state.blocks.get(id)).filter(Boolean), folded = bs.some(b => b.extra !== false && (this.map.has(b.id) || this.support(b)));
    return folded ? { html: 'Keep open', fn: () => { change('keep open', ids, () => bs.forEach(b => { b.extra = false; Store.saveBlock(state.docId, b, 0); })); renderAll(); } }
      : { html: 'Fold', fn: () => { change('shut away', ids, () => bs.forEach(b => { b.extra = true; this.fresh.delete(b.id); this.core.delete(b.id); this.st.delete(b.id); Store.saveBlock(state.docId, b, 0); })); renderAll(); } };
  }
};
$('xfAll').onclick = () => Extras.toggleAll();

// ---------------------------------------------------------------- answers folded under a block (made by earlier versions; a new answer stays in its thread, js/ask.js)
const Folds = {
  html(b) {
    return (b.folds || []).map(f => '<details class="cfold" data-fid="' + esc(f.id) + '"><summary>' + esc(String(f.q || '').slice(0, 140)) + '</summary><div class="cfa view" data-fp="m">' + (f.a ? claudeHtml(f.a) : '<span class="ph">No answer yet. Ask a follow-up to get one.</span>') + '</div>' +
      (f.more || []).map((m, i) => '<div class="cfq">' + esc(String(m.q || '')) + '</div><div class="cfa view" data-fp="' + i + '">' + claudeHtml(m.a || '') + '</div>').join('') +
      '<div class="cfrow hint"><button class="lnk" data-cfold="cmt" title="Opens it as a thread beside the block">Ask a follow-up</button><button class="lnk muted" data-cfold="aside" title="Add this answer below the block as an aside">Add as aside</button>' +
      ((f.hl || []).length ? '<button class="lnk muted" data-cfold="keep" title="Keep only the parts you highlighted; remove the rest">Keep highlights</button>' : '') + '<button class="lnk muted" data-cfold="rm">Remove</button></div></details>').join('');
  },
  render(el, b) { const host = el.querySelector(':scope > .xfolds'); if (!host) return; const sig = JSON.stringify(b.folds || []); if (host.dataset.sig === sig) return; host.dataset.sig = sig; const open = new Set([...host.querySelectorAll('details[open]')].map(d => d.dataset.fid)); host.innerHTML = this.html(b); open.forEach(id => { const d = host.querySelector('[data-fid="' + CSS.escape(id) + '"]'); if (d) d.open = true; }); this.paint(host, b); },
  // your highlights in a folded answer: f.hl = [{q, col, p}] (p = 'm' for the answer, i for follow-up i)
  paint(host, b) { for (const f of b.folds || []) for (const h of f.hl || []) { const box = host.querySelector('[data-fid="' + CSS.escape(f.id) + '"] .cfa[data-fp="' + (h.p || 'm') + '"]'); if (box) wrapQuote(box, h.q, () => { const m = document.createElement('mark'); m.className = 'hl fhl hl-' + (h.col || 'yellow'); return m; }); } },
  partSrc(f, p) { return p === 'm' || p == null ? f.a || '' : ((f.more || [])[+p] || {}).a || ''; },
  partBox(bid, fid, p) { return document.querySelector('#b-' + CSS.escape(bid) + ' > .xfolds [data-fid="' + CSS.escape(fid) + '"] .cfa[data-fp="' + p + '"]'); },
  whole(f) { return [f.a || ''].concat((f.more || []).filter(m => m.a && !m.pending).map(m => 'Q: ' + m.q + '\n\n' + m.a)).filter(Boolean).join('\n\n'); },
  // the answer (or a part of it) below the block, as an aside
  toAside(bid, f, text) { if (!text) return; if (state.editing) stopEdit(); const nb = insertAfter(bid, 'box:intu', { text, title: String(f.q || 'Claude').replace(/\s+/g, ' ').slice(0, 100), aside: { t: now(), by: 'claude' } }, false); if (!nb) return; toast('Added below as an aside', 'Undo', undo); const el = $('b-' + nb.id); if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => el.classList.remove('flash'), 1500); } },
  // the answer (or a part of it) in the comment thread on the side: the question's thread is reopened (its "answered in a fold" note becomes this text); move = the fold goes away
  toThread(bid, f, text, move) {
    const b = state.blocks.get(bid); if (!b || (!text && !move)) return; if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
    const cid = change(move ? 'move answer to comment' : 'answer part to comment', [bid], () => {
      let c = (b.comments || []).find(x => x.id === f.cid); const rep = { id: uid('r'), who: 'claude', text, t: now() };
      if (c) { const reps = (c.replies || []).slice(); const i = reps.findIndex(r => r.who === 'claude' && /^Answered in a fold under this block/.test(r.text || '')); if (i >= 0) reps[i] = Object.assign({}, reps[i], { text }); else if (text) reps.push(rep); c.replies = reps; delete c.resolved; }
      else { const more = move ? (f.more || []).filter(m => m.a && !m.pending).flatMap(m => [{ id: uid('r'), who: 'me', text: m.q, t: m.t || now() }, { id: uid('r'), who: 'claude', text: m.a, t: m.t || now() }]) : [];
        c = { id: uid('c'), quote: String(f.quote || '').slice(0, 4000), text: f.q || '', who: 'me', created: f.t || now(), replies: (text ? [rep] : []).concat(more) }; b.comments = (b.comments || []).concat([c]); }
      if (move) { b.folds = (b.folds || []).filter(x => x.id !== f.id); if (!b.folds.length) delete b.folds; }
      Store.saveBlock(state.docId, b, 0); return c.id; });
    state.activeCmt = cid; renderBlock(b); refreshCmtCards(b);
    if (move) { const ta = [...document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-creply]')].find(x => x.offsetParent); if (ta) ta.focus(); return; }
    toast('Added to the thread beside it', 'Undo', undo);
  },
  // ✂ keep only the highlighted parts of a folded answer (a part with nothing highlighted goes); undoable
  keep(bid, fid) {
    const b = state.blocks.get(bid); const f = b && (b.folds || []).find(x => x.id === fid); if (!f) return;
    const hl = f.hl || []; if (!hl.length) { toast('Highlight the parts to keep first (select words in the answer)'); return; }
    const parts = ['m'].concat((f.more || []).map((m, i) => String(i))); const out = {}, newHl = [];
    for (const p of parts) { const qs = hl.filter(h => (h.p || 'm') === p).map(h => h.q); if (qs.length) out[p] = hlKeepText(this.partSrc(f, p), this.partBox(bid, fid, p), qs); }
    change('keep highlights', [bid], () => {
      f.a = out.m || ''; hl.filter(h => (h.p || 'm') === 'm').forEach(h => newHl.push({ q: h.q, col: h.col || 'yellow', p: 'm' }));
      const more = []; (f.more || []).forEach((m, i) => { if (out[i] == null) return; const ni = String(more.length); more.push(Object.assign({}, m, { a: out[i], kept: true })); hl.filter(h => h.p === String(i)).forEach(h => newHl.push({ q: h.q, col: h.col || 'yellow', p: ni })); });
      if (more.length) f.more = more; else delete f.more; f.hl = newHl; f.kept = true; Store.saveBlock(state.docId, b, 0); });
    renderBlock(b); toast('Kept only the highlighted parts', 'Undo', undo);
  },
  click(e) { const r = e.target.closest('[data-cfold]'); if (!r) return; const d = r.closest('[data-fid]'), blk = r.closest('.blk'); const b = blk && state.blocks.get(blk.dataset.id); if (!b || !d) return;
    const k = r.dataset.cfold, f = (b.folds || []).find(x => x.id === d.dataset.fid); if (k !== 'rm') { if (!f) return; if (k === 'aside') this.toAside(b.id, f, this.whole(f)); if (k === 'cmt') this.toThread(b.id, f, f.a || this.whole(f), true); if (k === 'keep') this.keep(b.id, f.id); return; }
    change('remove answer', [b.id], () => { b.folds = (b.folds || []).filter(f => f.id !== d.dataset.fid); if (!b.folds.length) delete b.folds; Store.saveBlock(state.docId, b, 0); }); renderBlock(b); }
};

// select words in a folded ✦ answer → highlight / ✂ keep highlights / add as aside / put in the side comment
const FoldBub = {
  el: null, t: 0,
  ensure() {
    if (this.el) return this.el; const d = document.createElement('div'); d.className = 'selbub hlbub fbub'; d.hidden = true;
    d.innerHTML = ['yellow', 'green', 'pink', 'blue'].map(c => '<button data-fb="' + c + '" title="Highlight ' + c + '"><i class="dot hl-' + c + '"></i></button>').join('') + '<button data-fb="clear" title="Remove highlight">✕</button>' +
      '<button data-fb="keep" class="hlkeep" title="Keep only the highlighted parts of this answer; remove the rest">✂ Keep highlights</button><button data-fb="aside" class="hlkeep" title="Add the selected part below the block as an aside">＋ Aside</button><button data-fb="cmt" class="hlkeep" title="Put the selected part in the comment thread on the side">💬 Side comment</button>';
    d.addEventListener('pointerdown', e => { e.preventDefault(); this.capture(); }); // read the selection before anything can clear it
    d.addEventListener('mousedown', e => e.preventDefault());
    d.addEventListener('click', e => {
      const k = e.target.closest('[data-fb]'); if (!k) return; const act = k.dataset.fb;
      try {
        const b = state.blocks.get(this.bid); const f = b && (b.folds || []).find(x => x.id === this.fid);
        if (!f || !this.q) { toast('Select some words in the answer first'); return this.hide(); }
        const p = this.p, q = this.q, text = this.text || q; try { getSelection().removeAllRanges(); } catch (er) {} this.hide();
        if (act === 'aside') { Folds.toAside(b.id, f, text); return; }
        if (act === 'cmt') { Folds.toThread(b.id, f, text, false); return; }
        if (act === 'keep') { if (!(f.hl || []).some(h => (h.p || 'm') === p && h.q === q)) f.hl = (f.hl || []).concat([{ q, col: state.hlColor || 'yellow', p }]); Folds.keep(b.id, f.id); return; }
        if (act === 'clear') f.hl = (f.hl || []).filter(h => !((h.p || 'm') === p && (h.q.includes(q) || q.includes(h.q))));
        else f.hl = (f.hl || []).filter(h => !((h.p || 'm') === p && h.q === q)).concat([{ q, col: act, p }]);
        if (!f.hl.length) delete f.hl; Store.saveBlock(state.docId, b, 0); renderBlock(b);
      } catch (er) { toast('That didn’t work: ' + ((er && er.message) || er)); this.hide(); }
    });
    document.body.appendChild(d); return (this.el = d);
  },
  hide() { if (this.el) this.el.hidden = true; },
  capture() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const el = n => n && (n.nodeType === 1 ? n : n.parentElement);
    const box = el(sel.anchorNode) && el(sel.anchorNode).closest('.xfolds .cfa[data-fp]'); if (!box || !box.contains(sel.focusNode)) return false;
    const d = box.closest('[data-fid]'), blk = box.closest('.blk'); if (!d || !blk) return false;
    const rng = sel.getRangeAt(0); const q = selSource(rng).trim(); if (!q) return false;
    const b = state.blocks.get(blk.dataset.id); const f = b && (b.folds || []).find(x => x.id === d.dataset.fid); if (!f || f.pending) return false;
    const p = box.dataset.fp; if (p !== 'm' && (!(f.more || [])[+p] || f.more[+p].pending)) return false;
    this.bid = blk.dataset.id; this.fid = d.dataset.fid; this.p = p; this.q = q;
    let text = ''; try { text = hlKeepText(Folds.partSrc(f, p), box, [q]); } catch (e) {} this.text = text || q;
    return true;
  },
  check() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount || !this.capture()) return this.hide();
    const d = this.ensure(); d.hidden = false;
    const rr = sel.getRangeAt(0).getBoundingClientRect(); const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.max(8, Math.min(innerWidth - w - 8, rr.left + rr.width / 2 - w / 2)) + 'px';
    d.style.top = (rr.top - h - 8 < 56 ? rr.bottom + 8 : rr.top - h - 8) + 'px';
  }
};
document.addEventListener('selectionchange', () => { clearTimeout(FoldBub.t); FoldBub.t = setTimeout(() => FoldBub.check(), 160); });
document.addEventListener('scroll', () => { clearTimeout(FoldBub.t); FoldBub.t = setTimeout(() => FoldBub.check(), 60); }, true);

  return { hash, renderSide, SideReads, sideReadingMenu, fmtShort, fmtDate, markState, markItems, openMarkMenu, openMarkChip, Extras, Folds };
};
