/* NBRedraw(host, html): redraws a list or an answer in place. Used by js/organize.js, js/ask.js and js/pdf.js; needs nothing else. */
(function () {
'use strict';
// writes new HTML into a list or an answer that is already on screen: what stays is kept, so a redraw never swallows a press, drops the hover or moves the list
const rowKey = n => n.nodeType !== 1 ? '' : [n.tagName, n.classList[0] || '', n.id, n.dataset.course || '', n.dataset.sec || '', n.dataset.doc || '', n.dataset.jump || '', n.dataset.read || ''].join('|');
function patchKids(a, b) {
  const had = new Map(), kept = new Set(); for (const x of a.childNodes) { const k = rowKey(x); if (had.has(k)) had.get(k).push(x); else had.set(k, [x]); }
  let at = a.firstChild;
  for (const n of [...b.childNodes]) { const x = (had.get(rowKey(n)) || []).shift(); if (!x) { a.insertBefore(n, at); kept.add(n); continue; } kept.add(x);
    if (x === at) at = at.nextSibling; else a.insertBefore(x, at); if (x.isEqualNode(n)) continue;
    if (x.nodeType !== 1) { if (n.data.startsWith(x.data)) x.appendData(n.data.slice(x.data.length)); else x.data = n.data; continue; } // (added to, not replaced: what is selected in it stays selected)
    for (const t of [...x.attributes]) if (!n.hasAttribute(t.name)) x.removeAttribute(t.name); for (const t of n.attributes) if (x.getAttribute(t.name) !== t.value) x.setAttribute(t.name, t.value);
    patchKids(x, n); }
  for (const x of [...a.childNodes]) if (!kept.has(x)) x.remove();
}
function patchHtml(host, h) { const t = document.createElement('template'); t.innerHTML = h; patchKids(host, t.content); }
window.NBRedraw = patchHtml;
})();
