/* Menus and dialogs: the one menu that every button opens (openMenu), where it is placed, the "/" list, suggestions while typing, the insert menu,
   a block's own menu, the ⋯ menu of the top bar, and dialogs (modal).
   app.js calls NBMenus(host) once. All it uses of the notebook is listed first; app.js reaches only what is returned at the end. A menu only lists things:
   what an item does lives in the module it belongs to. Styles: css/shell.css. Tests: tests/shell.test.js, tests/modules.test.js. */
window.NBMenus = function (NBH) {
'use strict';
const $ = (id) => document.getElementById(id);
// small helpers
const { esc, uid, isMac } = NBH;
// the open note, undo
const { KINDS, RECALL, TYPES, state } = NBH;
// saving
const { Drive, openVersions, backupNotebookFile } = NBH;
// the open note: text as shown, numbering
const { ordered, plain } = NBH;
// math
const { RT } = NBH;
// notes and blocks
const { renderAll, setNoteView, toggleAsideMode, mergeAside, makeAside } = NBH;
// blocks
const { insertAfter, deleteBlocks, moveBlocks, convertBlocks, canBeComment, blocksToComments, duplicateBlocks, selIds, copyBlocks, VIEWS, setView, combineBlocks } = NBH;
// messages, menus and dialogs
const { openFind, toggleHelp } = NBH;
// courses, notes and outline
const { markItems, Extras } = NBH;
// comments and references
const { setCmtsHidden, cmtCount, addComment, selQuoteFor, COARSE, SelBub } = NBH;
// the text editor
const { refreshPreview, startEdit, stopEdit, ownLine, typeText, format } = NBH;
// Claude
const { photoAI, photoAside, chosenModelLabel, openModelChoice, isProofBlock, cleanUp, summarizeDoc, writeSection, makeOutline, askWidget, askVisual } = NBH;
// Claude, made later, so read when needed: NBH.Ask
// PDFs and the right panel
const { pickPrintout } = NBH;
// PDFs and the right panel, made later, so read when needed: NBH.SideNote, NBH.Panel
// drawing, made later, so read when needed: NBH.isInkDoc
// export, made later, so read when needed: NBH.blockLatex, NBH.copyText, NBH.exportItems
// import, made later, so read when needed: NBH.importTex


// ---------------------------------------------------------------- menus / popups
function closePops(keepMenu) { document.querySelectorAll('.pop' + (keepMenu ? '.ac' : '')).forEach(p => p.remove()); if (!keepMenu) document.querySelectorAll('.menu').forEach(p => p.remove()); state.ac = null; }
// where a menu or popup hangs: the button it was opened from; else the selected words, the block you're in, or the ⋯ button
function popRect(anchor) {
  const ok = r => r && (r.width || r.height || !anchor || !anchor.nodeType) && r.bottom > 0 && r.top < innerHeight ? r : null;
  if (anchor) { const r = ok(anchor.getBoundingClientRect()); if (r && (!anchor.nodeType || anchor.isConnected)) return r; }
  const s = getSelection(); if (s && s.rangeCount && $('blocks').contains(s.anchorNode)) { const r = s.getRangeAt(0).getBoundingClientRect(); if ((r.width || r.height) && r.bottom > 0 && r.top < innerHeight) return r; }
  const el = $('b-' + (state.editing || selIds()[0])); if (el) { const r = el.getBoundingClientRect(), top = Math.max(60, r.top), bottom = Math.min(top + 30, innerHeight); if (r.bottom > 60 && r.top < innerHeight) return { left: r.left + 40, right: r.right, top, bottom, width: 1, height: 1 }; }
  return $('barMore').getBoundingClientRect();
}
// below the anchor when it fits, else above, else on the roomier side with its own scrolling; never past an edge of the window
function placePop(m, r, was) { // was: the side it was on just before ('over', 'under'), kept while it fits there
  m.style.maxHeight = ''; const vv = window.visualViewport, H = vv ? vv.offsetTop + vv.height : innerHeight, w = m.offsetWidth, h = m.offsetHeight, under = H - 8 - (r.bottom + 4), over = r.top - 4 - 8;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + w > innerWidth - 8 ? r.right - w : r.left)) + 'px';
  const up = was === 'over' && h <= over ? true : was === 'under' && under >= 140 ? false : h > under && under < over; m.dataset.at = up ? 'over' : 'under';
  if (!up) { m.style.top = Math.max(8, r.bottom + 4) + 'px'; if (h > under) m.style.maxHeight = Math.max(140, under) + 'px'; }
  else { m.style.top = Math.max(8, r.top - h - 4) + 'px'; if (h > over) m.style.maxHeight = Math.max(140, over) + 'px'; }
  if (h > under && h > over && m.classList.contains('menu')) { m.style.maxHeight = H - 16 + 'px'; m.style.top = Math.max(8, H - 8 - h) + 'px'; } // too tall for either side: it may cover what you clicked, so that it needs no scrolling
  const b = m.getBoundingClientRect(); if (b.bottom > H - 4) m.style.top = Math.max(8, H - 8 - b.height) + 'px';
}
// a run of items with the same `cell` stands in a grid: t = small words, c = kinds of box in three columns, i = pictures (named on hover)
const cellHtml = (it, k, attr) => '<button ' + (attr || '') + ' data-k="' + k + '" class="cell' + (it.danger ? ' danger' : '') + (it.on ? ' lit' : '') + (it.sub ? ' msub" aria-haspopup="true" aria-expanded="false' : '') + '" title="' + esc(it.name + (it.hint ? '   ' + it.hint : '')) + '" aria-label="' + esc(it.name) + '">' + it.html + '</button>';
const cellRuns = (items, one) => items.map((it, k) => { const c = it.cell; return (c && (!k || items[k - 1].cell !== c) ? '<div class="cells c-' + c + '">' : '') + one(it, k) + (c && (!items[k + 1] || items[k + 1].cell !== c) ? '</div>' : ''); }).join('');
// the arrow keys in a list or a grid: the button to go to from the one at i, or -1 (nothing beside it)
function arrowTo(btns, i, key) {
  btns = [...btns]; const n = btns.length; if (!n) return -1; if (i < 0) return key === 'ArrowUp' ? n - 1 : key === 'ArrowDown' ? 0 : -1;
  const R = btns.map(b => b.getBoundingClientRect()), a = R[i], mid = r => (r.left + r.right) / 2, same = r => Math.abs((r.top + r.bottom) / 2 - (a.top + a.bottom) / 2) < 6;
  if (key === 'ArrowLeft' || key === 'ArrowRight') { const j = i + (key === 'ArrowRight' ? 1 : -1); return btns[j] && same(R[j]) ? j : -1; }
  const down = key === 'ArrowDown', y = r => down ? r.top : -r.bottom, all = R.map((_, j) => j).filter(j => !same(R[j])); if (!all.length) return i;
  const past = all.filter(j => y(R[j]) > y(a)), from = past.length ? past : all, near = Math.min(...from.map(j => y(R[j])));
  return from.filter(j => y(R[j]) - near < 6).sort((p, q) => Math.abs(mid(R[p]) - mid(a)) - Math.abs(mid(R[q]) - mid(a)))[0];
}
// items: { html, fn, key?, danger?, on? (a tick), sub? (() => items, opens in place) } | { cell, html, name, hint?, fn } | { head } | { sep } | { row: html, act: k => … } (buttons data-r that keep the menu open)
let menuShut = null; // the button whose menu a press on it just closed: the click that follows doesn't open it again
// a submenu opens beside its row and the menu under it stays where it is; with no room at either side (a phone) it takes that menu's place until you go back
function openMenu(anchor, items) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return null; }
  closePops();
  const P = []; let act = 0, timer = 0; // the open menus, outermost first: { el, items, btns, idx, row }; act: the one the keys move in
  const draw = p => {
    p.idx = -1;
    p.el.innerHTML = (p.name ? '<button role="menuitem" class="mback" data-back="1">' + esc(p.name) + '</button>' : '') + cellRuns(p.items, (it, k) => it.cell ? cellHtml(it, k, 'role="menuitem"') : it.head ? '<div class="mh">' + esc(it.head) + '</div>' : it.sep ? '<hr>' : it.row ? '<div class="mrowx" data-k="' + k + '">' + it.row() + '</div>' :
      '<button role="menuitem' + (it.on === undefined ? '' : 'checkbox" aria-checked="' + !!it.on) + '" data-k="' + k + '" class="' + (it.danger ? 'danger' : '') + (it.sub ? ' msub' : '') + (it.on ? ' ticked' : '') + '"' + (it.sub ? ' aria-haspopup="true" aria-expanded="false"' : '') + '>' + it.html + '</button>');
    { const IC = /^\s*((?:\p{Extended_Pictographic}|\p{So}|\p{Sm}|[@＋⧉•?])\uFE0F?)\s+/u, bs = [...p.el.querySelectorAll('button[data-k]:not(.cell)')], hit = bs.filter(b => b.firstChild && b.firstChild.nodeType === 3 && IC.test(b.firstChild.data));
      if (hit.length >= 2) bs.forEach(b => { const t = b.firstChild, g = t && t.nodeType === 3 && t.data.match(IC); if (!g && t && t.nodeType === 1) return; const i = document.createElement('i'); i.className = 'mic'; i.setAttribute('aria-hidden', 'true'); if (g) { i.textContent = g[1]; t.data = t.data.slice(g[0].length); } b.prepend(i); }); }
    p.btns = [...p.el.querySelectorAll('button')];
  };
  const add = (its, row, name) => {
    const el = document.createElement('div'), p = { el, items: its, row, name: '' }, n = P.length; el.className = 'menu'; el.setAttribute('role', 'menu'); if (anchor && anchor.closest && anchor.closest('#side')) el.dataset.side = '1';
    el.addEventListener('mousedown', e => e.preventDefault()); el.addEventListener('click', e => click(p, e)); el.addEventListener('pointerover', e => over(p, e));
    document.body.appendChild(el); draw(p); P.push(p);
    if (!row) { placePop(el, popRect(anchor)); return p; }
    row.classList.add('open'); row.setAttribute('aria-expanded', 'true'); const up = P[n - 1].el.getBoundingClientRect(), r = row.getBoundingClientRect(), w = el.offsetWidth, right = innerWidth - 8 - up.right, left = up.left - 8, vv = window.visualViewport, H = (vv ? vv.offsetTop + vv.height : innerHeight) - 8;
    let x, y; const lead = n > 1 && P[n - 2].el.getBoundingClientRect().left > up.left && w <= left; // (the menu before it went left: so does this one, not back over the first)
    if (w <= right || w <= left) { x = w <= right && !lead ? up.right - 2 : up.left - w + 2; y = r.top - 5; }
    else { p.name = name; draw(p); el.style.minWidth = up.width + 'px'; P[n - 1].el.style.visibility = 'hidden'; x = Math.min(up.left, innerWidth - 8 - el.offsetWidth); y = up.top; }
    el.style.maxHeight = H - 8 + 'px'; el.style.left = Math.max(8, x) + 'px'; el.style.top = Math.max(8, Math.min(y, H - el.offsetHeight)) + 'px'; return p;
  };
  const cut = n => { clearTimeout(timer); while (P.length > n) { const p = P.pop(); p.el.remove(); if (P.length) P[P.length - 1].el.style.visibility = ''; if (p.row) { p.row.classList.remove('open'); p.row.setAttribute('aria-expanded', 'false'); } } act = Math.min(act, Math.max(0, P.length - 1)); };
  const shut = () => { cut(0); document.removeEventListener('keydown', keys, true); document.removeEventListener('pointerdown', off, true); document.removeEventListener('mousedown', off, true); };
  const into = (p, k) => { const n = P.indexOf(p) + 1, row = p.el.querySelector('button[data-k="' + k + '"]'); clearTimeout(timer); if (P[n] && P[n].row === row) return P[n]; cut(n);
    return add(p.items[k].sub(), row, p.items[k].name || new DOMParser().parseFromString(p.items[k].html.replace(/<small[^>]*>[\s\S]*?<\/small>/g, ''), 'text/html').body.textContent.trim()); };
  const on = (p, i) => { p.idx = i; p.btns.forEach((b, j) => b.classList.toggle('on', j === i)); if (p.btns[i]) p.btns[i].scrollIntoView({ block: 'nearest' }); };
  const pick = (p, k) => { const it = p.items[k]; if (it.sub) { act = P.indexOf(into(p, k)); return; } shut(); it.fn(); };
  const back = () => { const row = P[P.length - 1].row; cut(P.length - 1); act = P.length - 1; on(P[act], P[act].btns.indexOf(row)); };
  const click = (p, e) => {
    if (e.target.closest('[data-back]')) { back(); return; }
    const rb = e.target.closest('[data-r]'); if (rb) { const h = rb.closest('.mrowx'), it = p.items[+h.dataset.k]; it.act(rb.dataset.r); if (p.el.isConnected) { h.innerHTML = it.row(); p.btns = [...p.el.querySelectorAll('button')]; } return; }
    const b = e.target.closest('button[data-k]'); if (b) pick(p, +b.dataset.k);
  };
  // the mouse resting on a row opens its submenu, or shuts another row's; the wait lets the pointer cross other rows on its way there
  const over = (p, e) => { if (e.pointerType !== 'mouse') return; const n = P.indexOf(p) + 1, b = e.target.closest('button'); if (!b || !n) return; clearTimeout(timer); act = n - 1; if (p.idx >= 0) on(p, -1);
    if (P[n] && P[n].row === b) return; const sub = b.matches('.msub'); if (sub || P[n]) timer = setTimeout(() => { if (!p.el.isConnected) return; if (sub) into(p, +b.dataset.k); else cut(n); }, P[n] ? 260 : 130); };
  const keys = (e) => {
    if (!P.length || !P[0].el.isConnected) { shut(); return; }
    const p = P[act], b = p.btns[p.idx], stop = () => { e.preventDefault(); e.stopPropagation(); };
    const side = /^Arrow(Left|Right)$/.test(e.key) && b && b.matches('.cell') ? arrowTo(p.btns, p.idx, e.key) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || side >= 0) { stop(); if (P.length > act + 1) cut(act + 1); on(p, side >= 0 ? side : arrowTo(p.btns, p.idx, e.key)); }
    else if (e.key === 'ArrowRight' && b && b.matches('.msub') || e.key === 'Enter' && b) { stop(); b.click(); if (P[act] && P[act] !== p) on(P[act], P[act].name ? 1 : 0); }
    else if (e.key === 'ArrowLeft' && P.length > 1) { stop(); back(); }
    else if (e.key === 'Escape') { stop(); if (P.length > 1) back(); else shut(); } // (only the menu closes, not the block you're typing in)
    else if (e.key === 'Tab') { stop(); shut(); }
    else { const it = p.items.findIndex(x => x.key && x.key === e.key); if (it >= 0) { stop(); pick(p, it); } }
  };
  const off = (ev) => { if (!P.length || !P[0].el.isConnected) { shut(); return; } if (!P.some(p => p.el.contains(ev.target))) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) menuShut = { a: anchor, t: Date.now() }; } };
  const m = add(items).el; document.addEventListener('keydown', keys, true);
  setTimeout(() => { if (m.isConnected) { document.addEventListener('pointerdown', off, true); document.addEventListener('mousedown', off, true); } }, 0);
  return m;
}
const KEY = isMac ? '⌘' : 'Ctrl+', SHIFT = isMac ? '⇧' : 'Shift+', ALT = isMac ? '⌥' : 'Alt+';
// every kind of block, the six you use most first; typing narrows it down, names that start with what you typed on top
const COMMON = ['p', 'h2', 'math', 'box:def', 'box:thm', 'box:ex'];
function typeList(q) {
  q = (q || '').trim().toLowerCase(); const often = COMMON.concat(['box:proof', 'h1', 'h3', 'box:sol', 'box:prob', 'box:lem']);
  const at = t => { const i = often.indexOf(t[0]); return i < 0 ? 50 + TYPES.indexOf(t) : i; }, starts = t => t[1].toLowerCase().startsWith(q) || t[2].toLowerCase().startsWith(q);
  return TYPES.filter(t => !q || t[1].toLowerCase().includes(q) || t[2].toLowerCase().includes(q) || t[0].includes(q)).sort((x, y) => (q ? starts(y) - starts(x) : 0) || at(x) - at(y));
}
// all of them at a glance: words for text, a coloured dot for each kind of box, pictures for the rest. `on(type)` is what a press does
const PICS = (d => ({ ink: d('<path d="m11.5 3 3.5 3.5L7 14.5H3.5V11z"/>'), table: d('<rect x="2.500" y="3.500" width="13" height="11" rx="1.500"/><path d="M2.500 7.500h13M7.500 3.500v11"/>'), image: d('<rect x="2.500" y="3.500" width="13" height="11" rx="1.500"/><circle cx="6.500" cy="7" r="1.200"/><path d="m3 13 4-3.500 2.500 2 2.500-2.500 3.500 3.500"/>'),
  code: d('<path d="m6 5.500-3.500 3.500L6 12.500M12 5.500 15.500 9 12 12.500"/>'), divider: d('<path d="M2.500 9h13"/>'), pdf: d('<path d="M4 2.500h7l3.500 3.500v9.500H4z"/><path d="M11 2.500V6h3.500M6.500 9.500h5M6.500 12h3"/>'), demo: d('<path d="M2.500 5.500h7M13 5.500h2.500M2.500 12.500h2.500M8.500 12.500h7"/><circle cx="11" cy="5.500" r="1.800"/><circle cx="6.500" cy="12.500" r="1.800"/>'),
  photo: d('<path d="M2.500 6h3L7 4h4l1.500 2h3v8.500h-13z"/><circle cx="9" cy="10" r="2.500"/>'), copy: d('<rect x="6.500" y="6.500" width="9" height="9" rx="1.500"/><path d="M4 11.500h-.500a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1V4"/>'), up: d('<path d="M9 15V3.500M4.500 8 9 3.500 13.500 8"/>'), down: d('<path d="M9 3v11.500M4.500 10 9 14.500l4.500-4.500"/>'), del: d('<path d="M3.500 5h11M7 5V3.500h4V5M5 5l.7 9.500h6.600L13 5"/>') }))(p => '<svg viewBox="0 0 18 18" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>');
const DOT = { def: 'def', thm: 'thm', prop: 'thm', lem: 'thm', cor: 'thm', claim: 'thm', proof: 'thm', ex: 'ex', pencil: 'ex', prob: 'ex', sol: 'ex', warn: 'warn', fix: 'warn' };
function typeCells(on, skip) {
  const info = t => TYPES.find(x => x[0] === t), has = t => !(skip || []).includes(t), cell = (c, t, html, name) => ({ cell: c, t, html, name: name || info(t)[1], hint: /^(p|ink|table|image)$/.test(t) ? '' : info(t)[2], fn: () => on(t) });
  return [['p', 'Text'], ['h1', 'H1'], ['h2', 'H2'], ['h3', 'H3'], ['math', 'Equation']].map(([t, l]) => cell('t', t, l))
    .concat(['def', 'thm', 'ex', 'proof', 'lem', 'prop', 'cor', 'claim', 'rmk', 'prob', 'sol', 'pencil', 'intu', 'motiv', 'warn', 'sum', 'fix', 'ask'].map(k => { const l = k === 'ask' ? 'Question' : info('box:' + k)[1]; return cell('c', 'box:' + k, '<i style="--c:var(--k-' + (DOT[k] || 'rmk') + ')"></i>' + esc(l), k === 'ask' ? '' : l); }),
      ['ink', 'table', 'image', 'code', 'divider'].filter(has).map(t => cell('i', t, PICS[t])));
}
// put a new block after this one; an empty text block becomes the new block instead
function insertType(id, type) {
  const b = state.blocks.get(id); if (state.editing) stopEdit();
  const cur = state.blocks.get(id); if (cur && b.type === 'p' && !(cur.text || '').trim() && !(cur.comments || []).length) { if (type === 'p') startEdit(id); else convertBlocks([id], type); return; }
  insertAfter(id, type);
}
function openInsertMenu(anchor, afterId) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return; }
  closePops(); const rect = popRect(anchor), p = document.createElement('div'); p.className = 'pop ins'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Insert');
  p.innerHTML = '<div class="inshead"><input type="search" placeholder="Search" aria-label="Search kinds of block"><small aria-hidden="true"></small></div><div class="inslist" role="listbox"></div>'; document.body.appendChild(p);
  const inp = p.querySelector('input'), host = p.querySelector('.inslist'), tip = p.querySelector('.inshead small'); let list = [], idx = 0;
  const more = [['PDF pages', PICS.pdf, () => { if (state.editing) stopEdit(); pickPrintout(afterId); }], ['LaTeX', '<b>TeX</b>', () => { if (state.editing) stopEdit(); NBH.importTex(afterId); }], ['Interactive demo', PICS.demo, () => askWidget(afterId)], ['Whiteboard photo', PICS.photo, () => photoAside({ ids: [afterId], quote: '' })]];
  const fl = state.editing && state.field, at = fl && { field: fl.dataset.field || fl.dataset.cell, caret: fl.selectionStart }, back = () => { if (state.editing) startEdit(state.editing, at || {}); }; // the caret where it was
  const shut = () => { p.remove(); document.removeEventListener('pointerdown', off, true); };
  const draw = () => {
    const q = inp.value.trim().toLowerCase(); idx = 0;
    list = q ? typeList(q).map(t => ({ name: t[1], hint: t[0] === 'p' ? '' : t[2], fn: () => insertType(afterId, t[0]) })).concat(more.filter(x => x[0].toLowerCase().includes(q)).map(x => ({ name: x[0], hint: '', fn: x[2] })))
      : typeCells(t => insertType(afterId, t)).concat(more.map(x => ({ cell: 'i', html: x[1], name: x[0], fn: x[2] })));
    host.innerHTML = cellRuns(list, (it, k) => it.cell ? cellHtml(it, k, 'role="option"') : '<button role="option" data-k="' + k + '">' + esc(it.name) + '<small>' + esc(it.hint) + '</small></button>') || '<div class="hint">No match</div>'; show();
  };
  // the one the keys are on, and beside the search box what the one under the pointer is called and what to type for it
  const say = k => { const it = list[k]; tip.textContent = it && it.cell ? (it.cell === 'i' ? it.name + '  ' : '') + (it.hint || '') : ''; };
  const show = () => { host.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === idx)); say(idx); };
  host.addEventListener('mouseover', e => { const b = e.target.closest('[data-k]'); say(b ? +b.dataset.k : idx); }); host.addEventListener('mouseleave', () => say(idx));
  const pick = k => { const it = list[k]; if (!it) return; shut(); it.fn(); };
  const off = ev => { if (!p.isConnected) { shut(); return; } if (!p.contains(ev.target)) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) { menuShut = { a: anchor, t: Date.now() }; back(); } } };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (/^Arrow/.test(e.key)) { if (/Left|Right/.test(e.key) && inp.value) return; e.preventDefault(); const bs = host.querySelectorAll('button'), to = arrowTo(bs, idx, e.key); if (to < 0) return; idx = to; show(); bs[idx].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') { e.preventDefault(); shut(); back(); }
  });
  host.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) pick(+b.dataset.k); });
  p.addEventListener('mousedown', e => { if (e.target !== inp) e.preventDefault(); });
  draw(); placePop(p, rect); setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  if (!COARSE.matches) inp.focus({ preventScroll: true }); // (on a phone the list matters more than the keyboard)
}
// Ask about the selected words, else the selected blocks or the block you're in, else the whole note
// the one way into Ask: about the selected words, else the block you are in, else the whole note (js/ask.js decides which)
function askHere() { SelBub.hide(); NBH.Ask.open(); }
function turnItems(ids) {
  const one = ids.length < 2;
  return (one ? [] : [{ html: 'Join into one box', sub: () => ['prob', 'sol', 'proof', 'thm', 'lem', 'claim', 'def', 'ex', 'rmk'].map(k => ({ cell: 'c', html: '<i style="--c:var(--k-' + (DOT[k] || 'rmk') + ')"></i>' + esc(KINDS[k].label), name: KINDS[k].label, fn: () => combineBlocks(ids, k) })) }, { sep: 1 }])
    .concat(typeCells(t => convertBlocks(ids, t), ['image', 'divider'].concat(one ? [] : ['ink'])), ids.some(canBeComment) ? [{ sep: 1 }, { html: ids.length > 1 ? 'Comments' : 'Comment', fn: () => blocksToComments(ids) }] : []);
}
function openBlockMenu(id, anchor, first) { // first: rows before the rest
  const b = state.blocks.get(id); const ids = state.sel.has(id) && state.sel.size > 1 ? selIds() : [id];
  openMenu(anchor, (first || []).concat([
    tile('ask', 'Ask', KEY + 'J', { fn: askHere }), tile('lost', 'Lost here', '', { fn: () => NBH.Ask.lostHere() }), tile('note', 'Comment', KEY + SHIFT + 'M', { fn: () => addComment(id, '', '', 'me') }),
    tile('mark', 'Mark', KEY + SHIFT + 'K', { sub: () => markItems(ids) }), tile('turn', 'Turn into', '', { sub: () => turnItems(ids) }), tile('spark', 'Claude', 'Explain, tidy, draw', { sub: () => claudeItems(id, ids) })].concat(window.RecallView && window.RecallView.addBlocks ? [tile('cards', 'Recall', 'Add to Recall', { fn: () => window.RecallView.addBlocks(ids) })] : [], [
    tile('dup', 'Copy', '', { sub: () => [{ html: ids.length > 1 ? 'Blocks' : 'Block', fn: () => copyBlocks(ids) }, { html: 'LaTeX', fn: () => NBH.copyText(ids.map(x => NBH.blockLatex(state.blocks.get(x), {})).join('\n\n'), 'LaTeX copied') }].concat(ids.length > 1 ? [] : [{ html: 'A link to this block', fn: () => NBH.copyText('@[' + id + ']', 'Link copied. Paste it in another block.') }]) }),
    tile('aside', 'Set aside', '', { sub: () => [b.aside ? { html: 'Merge into the main notes', fn: () => mergeAside(ids) } : { html: 'Aside', fn: () => makeAside(ids) }, Extras.menuItem(ids)] }),
    { cell: 'i', html: PICS.copy, name: 'Duplicate', hint: KEY + 'D', fn: () => duplicateBlocks(ids) }, { cell: 'i', html: PICS.up, name: 'Move up', hint: ALT + '↑', fn: () => moveBlocks(ids, -1) }, { cell: 'i', html: PICS.down, name: 'Move down', hint: ALT + '↓', fn: () => moveBlocks(ids, 1) },
    { cell: 'i', html: PICS.del, name: 'Delete', hint: '⌫', danger: 1, fn: () => deleteBlocks(ids) }])));
}
// what the AI can do with a block (also in its ⋯ menu): ask about it, make something from it, tidy it
function claudeItems(id, ids) {
  const b = state.blocks.get(id); const items = []; const multi = ids && ids.length > 1; const sq = !multi ? selQuoteFor(id) : ''; const t = { bid: id, quote: sq, blocks: multi ? ids : null };
  const ask = mode => () => NBH.Ask.ask(t, '', mode);
  items.push({ html: 'Explain', fn: ask('explain') });
  if (!multi && isProofBlock(b)) items.push({ html: 'Check this proof', fn: ask('proof') });
  if (!multi && b && b.type === 'box' && RECALL.has(b.kind)) items.push({ html: 'Quiz me on this', fn: ask('quiz') });
  items.push({ html: 'Make a visual', sub: () => visualItems(multi ? ids : [id], sq) });
  if (multi || isProofBlock(b)) items.push({ html: 'Outline ' + (multi ? 'these blocks' : 'this proof'), fn: () => makeOutline(multi ? ids : [id]) });
  if (!multi && b && (b.type === 'ink' || b.type === 'image')) items.push({ html: 'Type it up', fn: () => photoAI(id, 'transcribe') }, { html: 'Redraw as a clean diagram', fn: () => photoAI(id, 'diagram') });
  items.push({ html: 'Clean up', fn: () => cleanUp(multi ? ids : [id]) });
  return items;
}
// a tile in a menu: a small picture of what you get, and a word or two under it
const TILE = (d => ({
  clean: d('<path class="q" d="M5 8c4-4 6 4 10 0M4 17c5 3 7-4 11-1M5 26c3-3 7 3 10-1"/><path class="q" d="m19 17h5m-2-2.500 2.500 2.500-2.500 2.500"/><path class="a" d="M29 8h14M29 17h14M29 26h9"/>'),
  sum: d('<path class="q" d="M6 5h36M6 10h36M6 15h28"/><rect class="f" x="5" y="20" width="38" height="11" rx="2.500"/><path class="a" d="M10 25.500h22"/>'),
  outline: d('<path class="a" d="M6 7h3M12 17h3M12 27h3"/><path d="M14 7h26M20 17h20M20 27h14"/>'),
  visual: d('<path class="q" d="M8 4v25h34"/><path class="f" d="M10 28c8 0 8-20 15-20s7 20 15 20z"/><path class="a" d="M10 28c8 0 8-20 15-20s7 20 15 20"/>'),
  cards: d('<rect class="q" x="15" y="4" width="26" height="18" rx="3"/><rect class="s" x="7" y="11" width="26" height="19" rx="3"/><path class="a" d="M17 18.500c0-4 6-4 6-.500 0 2.200-3 2.200-3 4.500M20 26v.100"/>'),
  write: d('<path class="q" d="M6 7h36M6 14h24"/><path d="M6 27h13"/><path class="a" d="m24 28 1.500-5.500L37 11l4 4-11.500 11.500z"/>'),
  ask: d('<path d="M8 5h32v19H22l-7 6v-6H8z"/><path class="a" d="M21 12c0-4 7-4 7 0 0 2.500-3.500 2.500-3.500 5M24.500 20v.100"/>'),
  lost: d('<path class="q" d="M6 28c6-8 9 2 14-5"/><path class="a" d="M30 27c-5-6-8-9-8-13a8 8 0 0 1 16 0c0 4-3 7-8 13z"/><circle class="g" cx="30" cy="13.500" r="2.500"/>'),
  note: d('<path d="M8 5h32v19H22l-7 6v-6H8z"/><path class="a" d="M14 12h20M14 17.500h12"/>'),
  mark: d('<path class="q" d="M6 9h11M6 17h11M6 25h11"/><path class="f" d="M24 5h15v24l-7.500-6-7.500 6z"/><path class="a" d="M24 5h15v24l-7.500-6-7.500 6z"/>'),
  turn: d('<path class="q" d="M5 10h13M5 16h13M5 22h8"/><path class="a" d="M22 16h6m-2.500-2.500L28 16l-2.500 2.500"/><rect class="f" x="32" y="7" width="12" height="19" rx="2.500"/><rect x="32" y="7" width="12" height="19" rx="2.500"/>'),
  dup: d('<path class="q" d="M12 24H9V4h20v3"/><rect x="16" y="9" width="22" height="22" rx="2"/><path class="a" d="M21 16h12M21 21h12M21 26h7"/>'),
  spark: d('<path class="f" d="M22 4c1.500 9 4 11.500 13 13-9 1.500-11.500 4-13 13-1.500-9-4-11.500-13-13 9-1.500 11.500-4 13-13z"/><path class="a" d="M22 4c1.500 9 4 11.500 13 13-9 1.500-11.500 4-13 13-1.500-9-4-11.500-13-13 9-1.500 11.500-4 13-13z"/><path d="M38 4v6M35 7h6"/>'),
  aside: d('<path d="M5 7h22M5 13h22M5 19h22M5 25h14"/><rect class="f" x="33" y="8" width="11" height="14" rx="2"/><path class="a" d="M33 8v14"/>'),
  find: d('<path class="q" d="M5 7h14M5 14h8M5 21h8M5 28h14"/><circle class="a" cx="27" cy="14" r="8"/><path d="m33 20 8 8"/>'),
  show: d('<path d="M5 17c8-13 30-13 38 0-8 13-30 13-38 0z"/><circle class="a" cx="24" cy="17" r="5"/>'),
  beside: d('<rect class="q" x="5" y="4" width="18" height="26" rx="2.500"/><rect class="f" x="26" y="4" width="17" height="26" rx="2.500"/><rect class="a" x="26" y="4" width="17" height="26" rx="2.500"/><path class="q" d="M10 11h8M10 17h8"/>'),
  scratch: d('<rect class="q" x="6" y="4" width="36" height="26" rx="2.500"/><path class="a" d="M12 22c4-12 7-12 8-4s4 6 7-2 5-4 9 2"/>'),
  export: d('<path d="M13 15v14h22V15"/><path class="a" d="M24 22V4m-6 6 6-6 6 6"/>'),
  past: d('<path d="M13 9a13 13 0 1 1-2 9"/><path d="M12 3v7h7"/><path class="a" d="M24 10v8l6 3"/>'),
  drive: d('<path d="M14 27a7 7 0 0 1-1-14 11 11 0 0 1 21-1 7.500 7.500 0 0 1 0 15z"/><path class="a" d="M24 25v-9m-4 4 4-4 4 4"/>'),
  zip: d('<path d="M8 11h32v18H8zM6 4h36v7H6z"/><path class="a" d="M20 17h8"/>'),
  gear: d('<path d="M6 9h16M34 9h8M6 25h8M26 25h16"/><circle class="a" cx="28" cy="9" r="4.500"/><circle class="a" cx="20" cy="25" r="4.500"/>'),
  help: d('<circle class="q" cx="24" cy="17" r="13.500"/><path class="a" d="M20 13.500c0-5 8-5 8 0 0 3-4 3-4 6.500M24 24.500v.100"/>'),
  still: d('<rect class="q" x="5" y="4" width="38" height="26" rx="3"/><path class="a" d="M10 25c7 0 8-15 14-15s7 15 14 15"/>'),
  anim: d('<path class="q" d="M6 28C14 4 32 4 42 28"/><circle class="q" cx="10" cy="20" r="2.500"/><circle class="q" cx="17" cy="12.500" r="3"/><circle class="g" cx="28" cy="11" r="4.500"/>'),
  play: d('<path class="q" d="M6 11h36M6 24h36"/><circle class="g" cx="30" cy="11" r="4.500"/><circle class="g" cx="16" cy="24" r="4.500"/>'),
  pdf: d('<path d="M13 3h15l8 8v20H13z"/><path class="q" d="M28 3v8h8"/><text class="t" x="24.500" y="25">PDF</text>'),
  tex: d('<path d="M13 3h15l8 8v20H13z"/><path class="q" d="M28 3v8h8"/><text class="t" x="24.500" y="25">TeX</text>'),
  copy: d('<path class="q" d="M12 24H9V4h20v3"/><rect x="16" y="9" width="22" height="22" rx="2"/><text class="t" x="27" y="24.500">TeX</text>') }))(p => '<svg viewBox="0 0 48 34" width="37" height="26" aria-hidden="true">' + p + '</svg>');
const tile = (pic, label, does, o) => Object.assign({ cell: 'p', html: TILE[pic] + '<span>' + esc(label) + '</span>', name: label, hint: does }, o);
function visualItems(ids, sq) {
  const items = [tile('still', 'Still', 'A picture', { fn: () => askVisual(ids, false, sq) }), tile('anim', 'Animated', 'A picture that moves', { fn: () => askVisual(ids, true, sq) })];
  if (ids.length === 1) items.push(tile('play', 'Interactive', 'Something to play with', { fn: () => askWidget(ids[0], true) }));
  return items;
}
// what Claude can do with the whole note
function noteToolItems() {
  return [tile('clean', 'Clean up', 'Tidy these notes', { fn: () => cleanUp(state.order.slice()) }), tile('sum', 'Summarize', '', { fn: summarizeDoc }), tile('outline', 'Outline', '', { fn: () => makeOutline() }),
    tile('visual', 'Visual', 'Draw an idea', { sub: () => visualItems([], '') }), tile('cards', 'Cards', 'Suggest Recall cards from this note', { fn: () => { setNoteView('recall'); window.RecallView.suggest(); } }), tile('write', 'Write', 'Write a section', { fn: () => writeSection() })];
}
function slashMenu(b, f) {
  if (b.type !== 'p') return;
  const v = f.value, c = f.selectionStart, ls = v.lastIndexOf('\n', c - 1) + 1, m = v.slice(ls, v.indexOf('\n', c) < 0 ? v.length : v.indexOf('\n', c)).match(/^\/(\w*)$/); // (on any line of the block)
  if (!m) { if (state.ac && state.ac.kind === 'slash') closePops(true); return; }
  const q = m[1];
  const go = t => { if (f.value.trim() !== '/' + q) { ownLine(b.id, f, t); return; } b.text = ''; f.value = ''; if (t === 'p') { refreshPreview(b); return; } convertBlocks([b.id], t); };
  showAc(f, q ? typeList(q).map(t => ({ label: t[1], meta: t[0] === 'p' ? '' : t[2], fn: () => go(t[0]) })) : typeCells(go), 'slash');
}
// a block's name with its formulas drawn (one line high; a taller equation is only named); '' when it has none
function mathLabel(b) {
  const N = window.NB, s = b.type === 'math' ? '$' + (String(b.text).startsWith(window.AnnCore.TY) ? b.text : N.eqTex(b.text)) + '$' : String(b.title || b.text || '').split('\n').find(x => x.trim()) || '';
  if (b.type === 'math' && /\\begin|\\(under|over)brace|\n/.test(s)) return 'Equation';
  try { return s.length > 2 && s.includes('$') ? N.inlineHtml(s.replace(/@\[[^\]]+\]/g, '')) : ''; } catch (e) { return ''; }
}
function autoComplete(f) {
  const pos = f.selectionStart; const before = f.value.slice(0, pos);
  const m = before.match(/(^|[\s(])@([^\s@\[\]]{0,24})$/);
  if (!m) { if (state.ac && state.ac.kind === 'ref') closePops(true); return; }
  const q = m[2].toLowerCase();
  const cur = f.closest('.blk').dataset.id;
  const ALIAS = { def: 'def defn definition', thm: 'thm theorem', prop: 'prop proposition', lem: 'lem lemma', cor: 'cor corollary', ex: 'ex eg example', pencil: 'exercise try', prob: 'prob problem', sol: 'sol solution', claim: 'claim', proof: 'pf proof', rmk: 'rmk remark', motiv: 'motiv motivation why', ask: 'q question', fix: 'fix correction', sum: 'summary' };
  const key = (b) => b.type === 'math' ? 'eq equation' : (b.type === 'image' || b.type === 'ink') ? 'fig figure' : /^h/.test(b.type) ? 'sec section' : b.type === 'box' ? (ALIAS[b.kind] || '') : '';
  const rank = x => { const s = x.t.toLowerCase(), t = x.b.title || /^h/.test(x.b.type) ? s : ''; return !q || (x.b.type !== 'p' && (s.startsWith(q) || (x.lab + ' ' + x.k).toLowerCase().split(/\s+/).some(w => w.startsWith(q)))) ? 0 : t.includes(q) ? 1 : 2; }; // names before the words inside
  const cands = ordered().filter(b => b.id !== cur && state.nums[b.id] && (b.type !== 'p' || q.length >= 2)).map(b => ({ b, lab: state.nums[b.id].label, t: plain(b.title || b.text || (b.img && b.img.cap) || (b.ink && b.ink.cap) || ''), k: key(b) }))
    .filter(x => !q || (x.lab + ' ' + x.k + ' ' + x.t).toLowerCase().includes(q) || (x.lab + ' ' + x.k).toLowerCase().split(/\s+/).some(w => w.startsWith(q))).reverse().sort((x, y) => rank(x) - rank(y)).slice(0, 12);
  if (!cands.length) { closePops(true); return; }
  showAc(f, cands.map(x => ({ label: x.t.slice(0, 50) || '—', html: mathLabel(x.b), meta: x.lab, fn: () => { f.setSelectionRange(pos - m[2].length - 1, pos); typeText(f, '@[' + x.b.id + '] '); } })), 'ref');
}
function showAc(f, items, kind) {
  const was = state.ac && state.ac.kind === kind && state.ac.el.isConnected ? state.ac.el.dataset.at : '';
  document.querySelectorAll('.pop.ac').forEach(p => p.remove());
  if (!items.length) return;
  const p = document.createElement('div'); p.className = 'pop ac';
  p.innerHTML = cellRuns(items, (it, k) => it.cell ? cellHtml(it, k) : '<button data-k="' + k + '"><span>' + (it.html || esc(it.label)) + '</span><em>' + esc(it.meta) + '</em></button>'); p.querySelector('button').classList.add('on');
  document.body.appendChild(p);
  // at the caret: a long block's own bottom can be far away. It follows the caret as the page scrolls under it, and closes once that is out of sight
  const place = () => { const r = f.getBoundingClientRect(), c = RT.is(f) && getSelection().rangeCount ? getSelection().getRangeAt(0).getClientRects()[0] : null, at = c ? { left: r.left, right: r.right, top: c.top, bottom: c.bottom } : r;
    if (at.bottom < 44 || at.top > innerHeight) { p.remove(); state.ac = null; } else placePop(p, at, p.dataset.at || was); };
  p.addEventListener('mousedown', e => e.preventDefault());
  p.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; p.remove(); state.ac = null; items[+b.dataset.k].fn(); });
  state.ac = { el: p, items, idx: 0, kind, place }; place();
}
function popKey(e) {
  const ac = state.ac; if (!ac || !document.body.contains(ac.el)) return false;
  const btns = ac.el.querySelectorAll('button');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (/^Arrow(Left|Right)$/.test(e.key) && btns[ac.idx].matches('.cell'))) { e.preventDefault(); const to = arrowTo(btns, ac.idx, e.key); if (to < 0) return true; ac.idx = to; btns.forEach((b, k) => b.classList.toggle('on', k === ac.idx)); btns[ac.idx].scrollIntoView({ block: 'nearest' }); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const it = ac.items[ac.idx]; closePops(true); it.fn(); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closePops(true); return true; }
  return false;
}
function modal(html, cls) {
  const m = document.createElement('div'); m.className = 'modal' + (cls ? ' ' + cls : '');
  m.innerHTML = '<div class="mbox" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div>'; document.body.appendChild(m);
  const box = m.firstChild; const lab = box.querySelector('b'); if (lab) { lab.id = lab.id || uid('mt'); box.setAttribute('aria-labelledby', lab.id); }
  const back = document.activeElement;
  // a click on the dark backdrop closes a dialog — but not one that is working or holds a form (it has a Cancel button): that would lose the work
  const cancelBtn = () => [...m.querySelectorAll('[data-x="cancel"]')].find(x => /cancel/i.test(x.textContent)) || null;
  m.addEventListener('click', e => { if ((e.target === m && !cancelBtn()) || e.target.closest('[data-x="cancel"]')) m.remove(); });
  const focusable = () => [...box.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled]),button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null || x === document.activeElement);
  const keys = e => {
    if (!m.isConnected) { document.removeEventListener('keydown', keys, true); return; }
    const top = [...document.querySelectorAll('.modal')].pop(); if (top !== m) return; // the dialog in front handles the keys
    if (e.key === 'Escape' && !e.defaultPrevented && !(document.querySelector('.menu,.pop') && !m.contains(document.querySelector('.menu,.pop')))) { e.preventDefault(); e.stopPropagation(); const c = cancelBtn() || m.querySelector('[data-x="cancel"]'); if (c) c.click(); if (m.isConnected) m.remove(); return; }
    if (e.key === 'Tab') { const f = focusable(); if (!f.length) { e.preventDefault(); box.focus(); return; } const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); } } // Tab stays inside the dialog
  };
  document.addEventListener('keydown', keys, true);
  new MutationObserver((ms, ob) => { if (m.isConnected) return; ob.disconnect(); document.removeEventListener('keydown', keys, true); if (back && back.isConnected && !document.querySelector('.modal') && (document.activeElement === document.body || !document.activeElement)) { try { back.focus({ preventScroll: true }); } catch (e) {} } }).observe(document.body, { childList: true });
  setTimeout(() => { if (!m.isConnected || box.contains(document.activeElement)) return; const fld = box.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]),textarea:not([disabled])'); try { (fld || box).focus({ preventScroll: true }); } catch (e) {} }, 0);
  return m;
}
// what the page shows: a filter, comments, and whether new blocks are asides
function showItems() {
  const res = cmtCount(true), hid = document.body.classList.contains('nocmts');
  return Object.entries(VIEWS).map(([k, l]) => ({ html: l, on: state.view === k, fn: () => setView(k) }))
    .concat([{ sep: 1 }, { html: 'Comments', on: !hid, fn: () => setCmtsHidden(!hid) }], res || state.showResolved ? [{ html: 'Resolved comments' + (res ? '<small>' + res + '</small>' : ''), on: !!state.showResolved, fn: () => { state.showResolved = !state.showResolved; renderAll(); } }] : [],
      [{ sep: 1 }, { html: 'New blocks as asides', on: !!state.asideMode, fn: toggleAsideMode }]);
}
function moreItems() {
  const typed = !NBH.isInkDoc() && !document.body.classList.contains('pdfpage'), web = window.__web, drive = Drive.mcp && !(Drive.mcp.hidden && Drive.mcp.hidden());
  const shown = q => { const x = document.querySelector(q); return !!(x && x.offsetParent); };
  return (typed ? (shown('#topf [data-t=undo]') ? [] : [{ row: () => '<button data-r="undo" aria-label="Undo" title="Undo">↶</button><button data-r="redo" aria-label="Redo" title="Redo">↷</button>', act: k => format(k) }]).concat([
    tile('find', 'Find', 'Find and replace   ' + KEY + 'F', { fn: openFind }), tile('show', 'Show', 'What the page shows', { sub: showItems })]) : [])
    .concat([tile('beside', 'Beside', 'Open another note beside this one', { on: NBH.Panel.tab === 'note', fn: () => { if (NBH.Panel.tab === 'note') NBH.Panel.close(); else NBH.SideNote.show(); } }), tile('scratch', 'Scratch', 'Scratch paper', { on: !!NBH.Panel.scr, fn: () => NBH.Panel.toggle('scratch') })],
      typed ? [tile('spark', 'Claude', 'Clean up, summarize, draw', { sub: noteToolItems })] : [], [tile('export', 'Export', 'PDF or LaTeX', { sub: NBH.exportItems }), tile('past', 'Versions', 'Older copies of this note', { fn: openVersions })],
      drive ? [tile('drive', 'Drive', 'Google Drive backup', { fn: () => Drive.menu() })] : [],
      web ? [tile('gear', 'Settings', '', { fn: () => web.settings() })] : [tile('zip', 'Back up', 'Back up everything (.zip)', { fn: backupNotebookFile }), tile('gear', 'Model', 'Claude model: ' + chosenModelLabel(), { fn: openModelChoice })],
      [tile('help', 'Help', '?', { fn: () => toggleHelp(true) })]);
}
$('barMore').addEventListener('mousedown', e => e.preventDefault());
$('barMore').onclick = () => openMenu($('barMore'), moreItems());
// phone / small iPad: the notes drawer sits over a dim backdrop; a tap on it only closes the drawer (it doesn't reach the page underneath)
{ const side = $('side'), dim = document.createElement('div'); dim.className = 'sidedim'; dim.setAttribute('aria-hidden', 'true'); side.after(dim);
  const shut = e => { e.preventDefault(); e.stopPropagation(); if (!side.classList.contains('open') && !dim.classList.contains('hold')) return; side.classList.remove('open'); dim.classList.add('hold'); clearTimeout(dim._t); dim._t = setTimeout(() => dim.classList.remove('hold'), 450); };
  dim.addEventListener('pointerdown', shut); dim.addEventListener('touchstart', shut, { passive: false }); dim.addEventListener('mousedown', shut); dim.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  // the drawer hangs under the top bar, so the button that opened it closes it; so do Esc and any other button up there
  const bar = document.querySelector('header.bar'); if (window.ResizeObserver) new ResizeObserver(() => document.body.style.setProperty('--barh', bar.offsetHeight + 'px')).observe(bar);
  bar.addEventListener('click', e => { if (!e.target.closest('#sideBtn')) side.classList.remove('open'); });
  document.addEventListener('keydown', e => { if (e.key !== 'Escape' || e.isComposing || !side.classList.contains('open') || state.sideSel.size || side.querySelector('.inlinein') || document.querySelector('.menu,.pop,.modal,.wdlg') || getComputedStyle(side).position !== 'fixed') return; e.preventDefault(); e.stopPropagation(); side.classList.remove('open'); if (side.contains(document.activeElement)) $('sideBtn').focus(); }, true);
  side.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-sread]')) side.classList.remove('open'); }, true); }

// what app.js may use of this file
return {
  closePops, popRect, placePop, openMenu, KEY, SHIFT, openInsertMenu, askHere, turnItems, openBlockMenu, tile, slashMenu, autoComplete, popKey, modal
};
};
