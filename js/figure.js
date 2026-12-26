/* Small figures in Claude's answers. Claude writes one line; the page draws it, so it is quick, sharp, and follows the theme.
     [[flow: A | B | C]]        steps, each leading to the next          [[nest: A | B | C]]    A inside B inside C
     [[line: (0,1) open | ...]] intervals and points on a number line     [[table: a ; b | c ; d]] a small table, the first row its heads
     [[plot: name: x,y x,y ... | ...]] curves through points
   Kept on the answer as fig = { k, a: [parts] }. js/ask.js calls NBFigure(H) once. */
window.NBFigure = function (H) {
  'use strict';
  const RULE = '\nShow it, do not describe it: whenever a figure can carry part of the answer, end with exactly one of these lines and leave out the words it replaces. Skip it only when nothing can be shown.\n'
    + '[[flow: A | B | C]] steps, each leading to the next: why something follows (2 to 4 parts)\n'
    + '[[nest: A | B | C]] A is inside B, B inside C (2 to 4 parts)\n'
    + '[[line: (0,1) open | [2,inf) closed | 1.5 a point]] intervals and points on a number line, each with a short label (1 to 4 parts; plain numbers, inf, -inf)\n'
    + '[[plot: before: -2,0 -1,.3 0,1 1,.3 2,0 | after: ...]] curves, each a name and 8 to 15 points x,y (1 to 3 curves)\n'
    + '[[table: term ; meaning | a ; b]] a comparison, first the heads (at most 4 rows, 3 columns)\n'
    + 'Each part is at most 6 words, with math in $...$. The line stands alone, the last of the answer.';
  const KIND = 'flow|nest|line|plot|table', ONE = new RegExp('^[ \\t]*\\[\\[\\s*(' + KIND + ')\\s*:\\s*(.+?)\\s*\\]\\][ \\t]*$', 'im'), ANY = new RegExp('^[ \\t]*\\[\\[\\s*(?:' + KIND + ')\\s*:.*$', 'gim');
  function split(t, sep) { const out = ['']; let math = false; for (const c of t) { if (c === '$') math = !math; if (c === sep && !math) out.push(''); else out[out.length - 1] += c; } return out.map(x => x.trim()).filter(Boolean); }

  const num = s => { s = s.trim().replace(/[−–]/g, '-').replace(/\\infty|∞|infinity/i, 'inf'); const m = s.match(/^([-+]?)inf$/i); if (m) return m[1] === '-' ? -Infinity : Infinity; const f = s.match(/^([-+]?[\d.]+)\/([\d.]+)$/), v = f ? f[1] / f[2] : s ? Number(s) : NaN; return v; };
  function span(p) { // "(0,1] label", "2 label"
    p = p.replace(/^\$([^$]*)\$/, '$1'); let m = p.match(/^([[(])\s*([^,]+),\s*([^\])]+)([\])])\s*(.*)$/); if (m) { const a = num(m[2]), b = num(m[3]); return a < b ? { a, b, l: m[1] === '[' && a > -Infinity, r: m[4] === ']' && b < Infinity, t: m[5] } : null; }
    m = p.match(/^\{?([-−+]?[\d./]+)\}?\s*(.*)$/); const a = m ? num(m[1]) : NaN; return isFinite(a) ? { a, b: a, l: true, r: true, t: m[2] } : null;
  }
  function curve(p) { const m = p.match(/^(.*?):?\s*((?:[-−+]?[\d.]+\s*,\s*[-−+]?[\d.]+[\s;]*){3,})$/); if (!m) return null; const pts = m[2].match(/[-−+]?[\d.]+\s*,\s*[-−+]?[\d.]+/g).map(x => x.split(',').map(num)).filter(x => x.every(isFinite)).sort((a, b) => a[0] - b[0]); return pts.length > 2 && pts[0][0] < pts[pts.length - 1][0] ? { t: m[1].trim(), pts } : null; }
  function good(k, a) { return k === 'line' ? a.length > 0 && a.every(span) : k === 'plot' ? a.length > 0 && a.every(curve) : a.length > 1; }

  // the words of an answer, with a table written the Markdown way drawn where it stands
  const GRID = /(?:^|\n)([ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|[ \t]*(?:\n[ \t]*\|.+\|[ \t]*)+)(?=\n|$)/;
  function words(t, draw) {
    const m = String(t).match(GRID); if (!m) return draw(t); const a = t.slice(0, m.index).trim(), b = t.slice(m.index + m[0].length).trim(), rows = m[1].trim().split('\n').filter((_, i) => i !== 1);
    return (a ? draw(a) : '') + '<div class="fig f-table"><table>' + rows.map((r, i) => '<tr>' + split(r.trim().slice(1, -1), '|').map(c => (i ? '<td>' : '<th>') + lab(c) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table></div>' + (b ? words(b, draw) : '');
  }
  // takes the figure out of an answer
  function take(text) { text = String(text || ''); const m = text.match(ONE); if (!m) return { text }; const k = m[1].toLowerCase(), a = split(m[2], '|').slice(0, 5); return { text: text.replace(ANY, '').replace(/\n{3,}/g, '\n\n').trim(), fig: good(k, a) ? { k, a } : null }; }
  // while the answer is written: without the line that is still coming
  const hide = t => String(t || '').replace(ANY, '').replace(/\n[ \t]*\[\[?[ \t]*[a-z]*$/i, '').trimEnd();

  const lab = t => H.inlineHtml(String(t || '')), fmt = v => String(+v.toFixed(2)).replace('-', '−');
  function line(a) {
    const S = a.map(span), ends = S.flatMap(s => [s.a, s.b]).filter(isFinite), lo = ends.length ? Math.min(...ends) : 0, hi = ends.length ? Math.max(...ends) : 0, pad = (hi - lo || 2) * 0.22, x0 = lo - pad, x1 = hi + pad;
    const at = v => v === -Infinity ? 0 : v === Infinity ? 100 : +(((v - x0) / (x1 - x0)) * 100).toFixed(2);
    const ticks = [...new Set(ends)].sort((p, q) => p - q).filter((v, i, L) => !i || at(v) - at(L[i - 1]) > 9);
    return S.map((s, i) => '<div class="fl"><span class="ft">' + lab(s.t) + '</span><span class="fx c' + i + '">' + (s.a < s.b ? '<i style="left:' + at(s.a) + '%;width:' + (at(s.b) - at(s.a)).toFixed(2) + '%"></i>' : '')
      + (isFinite(s.a) ? '<b' + (s.l ? '' : ' class="o"') + ' style="left:' + at(s.a) + '%"></b>' : '') + (isFinite(s.b) && s.b > s.a ? '<b' + (s.r ? '' : ' class="o"') + ' style="left:' + at(s.b) + '%"></b>' : '') + '</span></div>').join('')
      + '<div class="fl fa"><span class="ft"></span><span class="fx">' + ticks.map(v => '<em style="left:' + at(v) + '%">' + fmt(v) + '</em>').join('') + '</span></div>';
  }
  function plot(a) {
    const C = a.map(curve).slice(0, 3), P = C.flatMap(c => c.pts), X = P.map(p => p[0]), Y = P.map(p => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(0, ...Y), y1 = Math.max(...Y, y0 + 1e-9), W = 240, T = 84;
    const px = x => +((x - x0) / (x1 - x0) * W).toFixed(1), py = y => +(4 + (1 - (y - y0) / (y1 - y0)) * (T - 8)).toFixed(1);
    const path = L => L.map((p, i) => { if (!i) return 'M' + px(p[0]) + ' ' + py(p[1]); const q = L[i - 1], o = L[i - 2] || q, n = L[i + 1] || p, x = [px(o[0]), px(q[0]), px(p[0]), px(n[0])], y = [py(o[1]), py(q[1]), py(p[1]), py(n[1])], r = v => +v.toFixed(1); return 'C' + [r(x[1] + (x[2] - x[0]) / 6), r(y[1] + (y[2] - y[0]) / 6), r(x[2] - (x[3] - x[1]) / 6), r(y[2] - (y[3] - y[1]) / 6), x[2], y[2]].join(' '); }).join('');
    return '<svg viewBox="0 0 ' + W + ' ' + T + '" aria-hidden="true"><path class="ax" d="M0 ' + py(0) + 'H' + W + (x0 < 0 && x1 > 0 ? 'M' + px(0) + ' 0V' + T : '') + '"/>' + C.map((c, i) => '<path class="c' + i + '" d="' + path(c.pts) + '"/>').join('') + '</svg><div class="fk"><em>' + fmt(x0) + '</em>' + C.map((c, i) => c.t ? '<span class="c' + i + '">' + lab(c.t) + '</span>' : '').join('') + '<em>' + fmt(x1) + '</em></div>';
  }
  function html(f) {
    if (!f || !Array.isArray(f.a) || !new RegExp('^(?:' + KIND + ')$').test(f.k) || !good(f.k, f.a)) return ''; const a = f.a;
    const body = f.k === 'flow' ? a.map((x, i) => '<div>' + (i ? '<i aria-hidden="true">→</i>' : '') + '<span>' + lab(x) + '</span></div>').join('')
      : f.k === 'nest' ? a.reduce((h, x) => '<div>' + h + '<span>' + lab(x) + '</span></div>', '')
        : f.k === 'table' ? '<table>' + a.map((r, i) => '<tr>' + split(r, ';').slice(0, 4).map(c => (i ? '<td>' : '<th>') + lab(c) + (i ? '</td>' : '</th>')).join('') + '</tr>').join('') + '</table>' : f.k === 'line' ? line(a) : plot(a);
    return '<div class="fig f-' + f.k + '">' + body + '</div>';
  }
  return { RULE, take, hide, html, words };
};
