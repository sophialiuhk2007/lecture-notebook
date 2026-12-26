/* The top bar, and the note's title: the row of editing buttons (TopBar) and which of them show for what is selected, the title typed in place with
   its short name and the quiet line under it, and the copy of the name in the bar once the title has scrolled away.
   app.js calls NBTopBar(host) once. All it uses of the notebook is listed first; app.js reaches only what is returned at the end. What a button does is
   format() in js/editor.js; its menus are in js/menus.js. Styles: css/shell.css, css/header.css. Tests: tests/shell.test.js, tests/modules.test.js. */
window.NBTopBar = function (host) {
'use strict';
const $ = (id) => document.getElementById(id);
// small helpers
const { esc, lsGet, lsSet } = host;
// the open note, undo
const { TYPES, state } = host;
// messages, menus and dialogs
const { toast, openMenu, openInsertMenu, turnItems } = host;
// messages, menus and dialogs, made later, so read when needed: host.KEY, host.SHIFT
// the open note: text as shown, numbering
const { ordered } = host;
// the text editor
const { startEdit, format, moreFormat } = host;
// blocks
const { insertAfter, selIds } = host;
// notes and blocks
const { newDoc } = host;
// drawing, made later, so read when needed: host.isInkDoc

function updateDocStat() {
  const m = state.docs.get(state.docId) || {}, t = new Date(m.created || NaN), out = [];
  if (!isNaN(t)) out.push(new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(t));
  if (host.isInkDoc()) { const n = ordered().filter(b => b.type === 'page').length; out.push(n + (n === 1 ? ' page' : ' pages')); }
  $('dstat').textContent = out.join(' · ');
}
// the note a first visit opens with: one line over it that starts your own
function starterBar() {
  const m = state.docs.get(state.docId), el = $('starter'), on = !!(m && m.starter && !lsGet('nb.starterDone')); el.hidden = !on;
  if (on && !el.firstChild) { el.innerHTML = '<button class="btn go" data-st="new">New note</button><button class="ib" data-st="x" aria-label="Dismiss" title="Dismiss">✕</button>'; el.onclick = e => { const k = e.target.closest('[data-st]'); if (!k) return; lsSet('nb.starterDone', '1'); starterBar(); if (k.dataset.st === 'new') newDoc(''); }; }
}
// a long title in parts, for showing only (the stored title never changes): "My notes · Lecture 34 — Fri 11/21/25 · Characters; …" is
// { name: 'Lecture 34', topic: 'Characters; …', date: 'Fri 11/21/25', lead: 'My notes', tag: '' }; null when there is nothing to split
const T_LEAD = /^(my (own )?(scribed )?notes|notes|review|lecture notes)$/i, T_NAME = /^(lecture|lec|class|section|recitation|week|chapter|ch|unit|session|seminar|discussion|pset|problem set|homework|hw)\b\.?\s*#?\w*\d/i,
  T_DATE = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*)?(?:\d{1,2}[\/.]\d{1,2}(?:[\/.]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*\d{4})?)$/i;
function splitTitle(title) {
  let t = String(title || '').trim(), tag = ''; const c = t.match(/\s*\(((?:test )?copy(?: \d+)?)\)$/i); if (c) { tag = c[1]; t = t.slice(0, c.index); }
  const parts = t.split(/\s+[·—–]\s+/).filter(Boolean); if (parts.length < 2) return tag && t ? { name: t, topic: '', date: '', lead: '', tag } : null;
  let lead = ''; if (T_LEAD.test(parts[0])) lead = parts.shift();
  if (!T_NAME.test(parts[0]) && t.length < 40) return null; // short enough to read whole
  const name = parts.shift(), at = parts.findIndex(x => T_DATE.test(x)), date = at < 0 ? '' : parts.splice(at, 1)[0];
  return { name, topic: parts.join(' · '), date, lead, tag };
}
// the page's own title: the name, and the topics in a quiet line under it. You type right in those two lines; nothing is swapped for a box, so nothing moves
let titleEd = null; // the title being typed: { id, t: the whole title before, sp, name, rest, out: the whole title now }
function titleTyping() { return !!titleEd; }
function titleShow() {
  const t = $('dtitle'), box = $('dtshow'), on = box.contains(document.activeElement); if (document.activeElement === t) return;
  if (on && titleEd && titleEd.id === state.docId && titleEd.out === t.value) return; // (your own typing)
  if (on) { titleEd = null; document.activeElement.blur(); return; } // (another note, or renamed elsewhere)
  const sp = splitTitle(t.value);
  box.hidden = !sp; t.classList.toggle('asleep', !!sp); t.tabIndex = sp ? -1 : 0; if (!sp) return;
  const b = box.querySelector('b'), s = box.querySelector('span'), rest = titleRest(sp);
  box.title = t.value; if (b.textContent !== sp.name) b.textContent = sp.name; if (s.textContent !== rest) s.textContent = rest; s.hidden = !rest;
}
function titleHides(sp) { // what the lines below say already: the date, if it is the same day, and the section
  const m = state.docs.get(state.docId) || {}, d = new Date(m.created || NaN), n = (sp.date.match(/\d+/g) || []).map(Number);
  return { date: !isNaN(d) && n.includes(d.getDate()), lead: !!sp.lead && sp.lead.toLowerCase() === (m.section || '').toLowerCase() };
}
function titleRest(sp) { const h = titleHides(sp); return [h.lead ? '' : sp.lead, h.date ? '' : sp.date, sp.topic, sp.tag].filter(Boolean).join(' · '); }
// the whole title again from its two lines; the parts that are not shown (the date) stay where they were
function titleJoin(E, name, rest) {
  const { t, sp } = E, h = titleHides(sp); if (name === E.name && rest === E.rest) return t;
  const at = t.indexOf(E.name), k = E.rest ? t.indexOf(E.rest, at + E.name.length) : -1;
  if (rest === E.rest) return (t.slice(0, at) + name + t.slice(at + E.name.length)).replace(/^\s*[·—–]\s*/, '').trim(); // (only the name: all after it stays as it is)
  if (k >= 0) { const mid = t.slice(at + E.name.length, k), tail = t.slice(k + E.rest.length); return (t.slice(0, at) + name + (rest ? mid + rest : mid.replace(/\s*[·—–]\s*$/, '')) + tail).replace(/^\s*[·—–]\s*/, '').trim(); }
  let lead = h.lead ? sp.lead : '', tag = '', r = rest;
  if (sp.lead && !h.lead && (r + ' · ').startsWith(sp.lead + ' · ')) { lead = sp.lead; r = r.slice(lead.length).replace(/^ · /, ''); }
  if (sp.tag && (' · ' + r).endsWith(' · ' + sp.tag)) { tag = sp.tag; r = r.slice(0, -tag.length).replace(/ · $/, ''); }
  return [lead, name + (h.date && sp.date ? ' — ' + sp.date : ''), r].filter(Boolean).join(' · ') + (tag ? ' (' + tag + ')' : '');
}
$('dtitle').addEventListener('focus', () => { if ($('dtitle').classList.contains('asleep')) $('dtshow').querySelector('b').focus({ preventScroll: true }); }); $('dtitle').addEventListener('blur', titleShow);
{ const box = $('dtshow'), b = box.querySelector('b'), s = box.querySelector('span'), line = el => el.textContent.replace(/\s+/g, ' ').trim();
  for (const el of [b, s]) {
    try { el.contentEditable = 'plaintext-only'; } catch (e) { el.contentEditable = 'true'; } el.setAttribute('role', 'textbox'); el.setAttribute('spellcheck', 'false'); el.setAttribute('aria-label', el === b ? 'Title' : 'Topics');
    el.addEventListener('focus', () => {
      const t = $('dtitle').value, sp = splitTitle(t); if (!titleEd && sp) titleEd = { id: state.docId, t, sp, name: sp.name, rest: titleRest(sp), out: t }; box.removeAttribute('title');
      if (el === s && s.scrollHeight > s.clientHeight + 2) { box.style.height = box.offsetHeight + 'px'; s.classList.add('all'); } }); // topics cut short are shown whole over the page, which stays where it is
    el.addEventListener('blur', e => { if (el === s) { s.classList.remove('all'); box.style.height = ''; s.scrollTop = 0; } if (box.contains(e.relatedTarget)) return; titleEd = null; setTimeout(titleShow, 0); });
    el.addEventListener('input', () => { const E = titleEd, t = $('dtitle'); if (!E || E.id !== state.docId) return; if (!el.textContent) el.textContent = ''; E.out = titleJoin(E, line(b), line(s)); t.value = E.out; t.dispatchEvent(new Event('input')); });
    el.addEventListener('paste', e => { e.preventDefault(); e.stopPropagation(); document.execCommand('insertText', false, ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').replace(/\s+/g, ' ')); });
    for (const k of ['copy', 'cut', 'drop']) el.addEventListener(k, e => { e.stopPropagation(); if (k === 'drop') e.preventDefault(); });
    el.addEventListener('keydown', e => { if (e.isComposing) return; const mod = e.metaKey || e.ctrlKey, g = getSelection();
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); const f = state.order[0]; if (f) startEdit(f, { at: 'start' }); else insertAfter(null, 'p'); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); el.blur(); return; }
      const down = el === b && !s.hidden && !mod && !e.shiftKey && (e.key === 'ArrowDown' || (e.key === 'ArrowRight' && g.isCollapsed && caretEnd(el, 1))), up = el === s && !mod && !e.shiftKey && (e.key === 'ArrowUp' || (e.key === 'ArrowLeft' && g.isCollapsed && caretEnd(el, 0)));
      if ((down || up) && (/Left|Right/.test(e.key) || caretEdge(el, down))) { e.preventDefault(); const to = down ? s : b, r = document.createRange(); to.focus({ preventScroll: true }); r.selectNodeContents(to); r.collapse(down); g.removeAllRanges(); g.addRange(r); }
      if (mod && /^[biu]$/i.test(e.key)) e.preventDefault(); if (!mod || /^[zyacvxbiu]$/i.test(e.key)) e.stopPropagation(); }); // (typing here is not a shortcut of the notes)
  }
  function caretEnd(el, end) { const g = getSelection(); if (!g.rangeCount) return false; const r = g.getRangeAt(0).cloneRange(), a = document.createRange(); a.selectNodeContents(el); if (end) a.setStart(r.endContainer, r.endOffset); else a.setEnd(r.startContainer, r.startOffset); return !a.toString(); }
  function caretEdge(el, down) { const g = getSelection(), q = g.rangeCount && g.getRangeAt(0).getBoundingClientRect(), p = el.getBoundingClientRect(); return !q || !q.height || (down ? q.bottom > p.bottom - q.height * .7 : q.top < p.top + q.height * .7); }
}
// the top bar names the note only once the page's own title has scrolled away
if (window.IntersectionObserver) new IntersectionObserver(es => { const e = es[es.length - 1]; $('barTitle').classList.toggle('away', !e.isIntersecting); }, { root: $('scroll') }).observe($('dtop'));
// the open note's name in the top bar (the window's title too)
function barTitle() {
  const m = state.docs.get(state.docId), b = $('barTitle'); b.hidden = !m; if (!m) return; const t = m.title || 'Untitled';
  b.querySelector('span').textContent = m.course || ''; b.querySelector('b').textContent = (splitTitle(t) || { name: t }).name; b.title = t; titleShow(); b.setAttribute('aria-label', t + (document.body.classList.contains('inkdoc') ? ', name and course' : ', go to the top')); document.title = t + ' · Lecture Notebook'; starterBar();
}
// a handwritten note has no title over its pages: its name in the top bar opens name, course and date
const headOpen = on => { document.body.classList.toggle('inkhead', on); if (!on) return; const r = $('barTitle').getBoundingClientRect(), h = $('dhead'); h.style.left = Math.max(8, Math.min(r.left, innerWidth - h.offsetWidth - 8)) + 'px'; h.style.top = r.bottom + 8 + 'px'; };
$('barTitle').onclick = () => { if (document.body.classList.contains('inkdoc')) headOpen(!document.body.classList.contains('inkhead')); else $('scroll').scrollTo({ top: 0, behavior: 'smooth' }); };
document.addEventListener('pointerdown', e => { if (document.body.classList.contains('inkhead') && !e.target.closest('#dhead,#barTitle')) headOpen(false); }, true);
$('dhead').addEventListener('keydown', e => { if (!document.body.classList.contains('inkhead') || !(e.key === 'Enter' || e.key === 'Escape')) return; if (e.key === 'Enter' && e.target.id === 'dcourse') return; e.preventDefault(); e.stopPropagation(); e.target.blur(); headOpen(false); $('barTitle').focus(); }, true);
// the top bar's own buttons: what you use most, without selecting or right-clicking first. The last one folds them away (remembered)
const TopBar = {
  t: 0, soon() { clearTimeout(this.t); this.t = setTimeout(() => this.paint(), 60); },
  ids() { return state.editing ? [state.editing] : selIds(); },
  paint() {
    const el = $('topf'), off = lsGet('nb.topf') === '0'; el.hidden = host.isInkDoc() || !state.docId; el.classList.toggle('shut', off);
    const svg = d => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">' + d + '</svg>', on = k => { try { return state.editing && document.queryCommandState(k) ? ' aria-pressed="true"' : ''; } catch (e) { return ''; } };
    const B = (f, h, t, x) => '<button data-t="' + f + '" title="' + t + '" aria-label="' + t.replace(/ \(.*/, '') + '"' + (x || '') + '>' + h + '</button>', b = state.blocks.get(this.ids()[0]), T = b && TYPES.find(x => x[0] === (b.type === 'box' ? 'box:' + b.kind : b.type)), name = !T ? 'Text' : T[0] === 'box:ask' ? 'Question' : T[0] === 'ink' ? 'Drawing' : T[1];
    const h = off ? B('fold', svg('<path d="m6 4 4 4-4 4"/>'), 'Show the formatting buttons', ' aria-expanded="false"') :
      B('undo', svg('<path d="M5 4 2 7l3 3"/><path d="M2 7h7.5a3.5 3.5 0 0 1 0 7H7"/>'), 'Undo (' + host.KEY + 'Z)') + B('redo', svg('<path d="m11 4 3 3-3 3"/><path d="M14 7H6.5a3.5 3.5 0 0 0 0 7H9"/>'), 'Redo (' + host.KEY + host.SHIFT + 'Z)') + '<i></i>' +
      B('type', '<span>' + esc(name) + '</span>' + svg('<path d="m5 6.5 3 3 3-3"/>'), 'Kind of block', ' class="ty" aria-haspopup="true"') + '<i></i>' +
      B('bold', '<b>B</b>', 'Bold (' + host.KEY + 'B)', on('bold')) + B('italic', '<em>I</em>', 'Italic (' + host.KEY + 'I)', on('italic')) + B('underline', '<u>U</u>', 'Underline (' + host.KEY + 'U)', on('underline')) + B('hl', '<span class="hlsw" style="background:var(--hl-' + state.hlColor + ')">a</span>', 'Highlight (' + host.KEY + host.SHIFT + 'H)') + B('math', '<em class="fx">fx</em>', 'Formula (' + host.KEY + host.SHIFT + 'E)') + '<i></i>' +
      B('ul', svg('<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>'), 'Bulleted list (' + host.KEY + host.SHIFT + '8)', ' class="wide"') + B('task', svg('<path d="m2 4.5 1.3 1.3L5.500 3M2 11l1.300 1.300 2.200-2.800M8.500 4.500H14M8.500 11H14"/>'), 'Checklist (' + host.KEY + host.SHIFT + '9)', ' class="wide"') +
      B('comment', svg('<path d="M2.5 3h11v8H8l-3 2.5V11H2.5z"/>'), 'Comment (' + host.KEY + host.SHIFT + 'M)', ' class="wide"') + B('insert', svg('<path d="M8 3v10M3 8h10"/>'), 'Insert a block', ' aria-haspopup="true"') + B('more', 'Aa', 'More formatting', ' aria-haspopup="true"') + B('fold', svg('<path d="m10 4-4 4 4 4"/>'), 'Hide these buttons', ' class="fold" aria-expanded="true"');
    if (el._h !== h) { const k = el.contains(document.activeElement) && document.activeElement.dataset.t; el.innerHTML = h; el._h = h; if (k) { const x = el.querySelector('[data-t="' + k + '"]'); if (x) x.focus(); } }
  },
  press(k, b) {
    if (k === 'fold') { lsSet('nb.topf', lsGet('nb.topf') === '0' ? '1' : '0'); this.paint(); return; }
    if (k === 'more') { openMenu(b, moreFormat()); return; }
    if (k === 'insert') { openInsertMenu(b, this.ids().pop() || state.order[state.order.length - 1]); return; }
    if (k === 'type') { const ids = this.ids(); if (!ids.length) { toast('Click into a block first'); return; } openMenu(b, turnItems(ids)); return; }
    format(k); this.soon();
  }
};
$('topf').addEventListener('mousedown', e => e.preventDefault()); // (the words you selected, or the caret, stay)
$('topf').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) TopBar.press(b.dataset.t, b); });
document.addEventListener('selectionchange', () => TopBar.soon());

// what app.js may use of this file
return {
  updateDocStat, splitTitle, titleTyping, titleShow, barTitle, TopBar
};
};
