/* The geometry behind the pen, with nothing of the notebook in it: points in, points out. js/drawing.js uses it as window.NBInkShape.
     cut(p, x, y, r)     what is left of a stroke after rubbing out a circle: null (not touched) or a list of strokes
     scribble(p)         is this a scribble meant to cross something out? null, or the area it covers
     covers(area, p)     does that area cover this stroke?
     shape(p)            the shape a stroke was meant to be, or null: a triangle, right triangle or diamond { t, x, y, w, h }, or an arrow
                         { t, x1, y1, x2, y2 }. vendor/dollar.js (the $1 recognizer) says what it looks like, the corners say where it goes
   A stroke is a flat list [x, y, pressure 0-100, x, y, pressure, …]. Test: tests/inkshape.test.js. */
window.NBInkShape = (function () {
'use strict';
// ---- rubbing out part of a stroke
function cut(p, x, y, r) {
  const n = p.length / 3, out = []; let cur = [], hit = false; const inside = i => Math.hypot(p[i * 3] - x, p[i * 3 + 1] - y) < r;
  const at = (i, t) => [0, 1, 2].map(c => p[i * 3 + c] + (p[i * 3 + 3 + c] - p[i * 3 + c]) * t), close = () => { if (cur.length) out.push(cur); cur = []; };
  if (inside(0)) hit = true; else cur.push(p[0], p[1], p[2]);
  for (let i = 0; i < n - 1; i++) {
    const ax = p[i * 3] - x, ay = p[i * 3 + 1] - y, dx = p[i * 3 + 3] - p[i * 3], dy = p[i * 3 + 4] - p[i * 3 + 1]; // where this piece of the line enters and leaves the circle
    const A = dx * dx + dy * dy, B = ax * dx + ay * dy, D = B * B - A * (ax * ax + ay * ay - r * r);
    if (A && D > 0) { const s = Math.sqrt(D), t0 = (-B - s) / A, t1 = (-B + s) / A;
      if (t0 < 1 && t1 > 0) { hit = true; if (t0 > 0) cur.push(...at(i, t0)); close(); if (t1 < 1) cur.push(...at(i, t1)); } }
    if (!inside(i + 1)) cur.push(p[i * 3 + 3], p[i * 3 + 4], p[i * 3 + 5]);
  }
  close(); if (!hit) return null;
  return out.filter(q => { let L = 0; for (let i = 3; i < q.length; i += 3) L += Math.hypot(q[i] - q[i - 3], q[i + 1] - q[i - 2]); return L > 1.5; }); // no crumbs
}

// ---- crossing out: back and forth at least five times over the same place
function hull(pts) {
  const s = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = l => { const h = []; for (const q of l) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  return half(s).concat(half(s.reverse()));
}
function scribble(p) {
  const n = p.length / 3; if (n < 12) return null; let cx = 0, cy = 0; for (let i = 0; i < n; i++) { cx += p[i * 3] / n; cy += p[i * 3 + 1] / n; }
  let xx = 0, xy = 0, yy = 0, L = 0; for (let i = 0; i < n; i++) { const x = p[i * 3] - cx, y = p[i * 3 + 1] - cy; xx += x * x; xy += x * y; yy += y * y; if (i) L += Math.hypot(p[i * 3] - p[i * 3 - 3], p[i * 3 + 1] - p[i * 3 - 2]); }
  const ang = 0.5 * Math.atan2(2 * xy, xx - yy), ux = Math.cos(ang), uy = Math.sin(ang); // the direction the hand moves in
  const along = i => (p[i * 3] - cx) * ux + (p[i * 3 + 1] - cy) * uy; let lo = 1e9, hi = -1e9; for (let i = 0; i < n; i++) { lo = Math.min(lo, along(i)); hi = Math.max(hi, along(i)); }
  const W = hi - lo; if (W < 14 || L < 4.5 * W) return null;
  let turns = 0, dir = 0, ext = along(0); for (let i = 1; i < n; i++) { const v = along(i); if (dir >= 0 ? v > ext : v < ext) { ext = v; if (!dir) dir = v > along(0) ? 1 : -1; } else if (Math.abs(v - ext) > 0.45 * W) { turns++; dir = dir >= 0 ? -1 : 1; ext = v; } }
  if (turns < 5) return null; const pts = []; for (let i = 0; i < n; i++) pts.push([p[i * 3], p[i * 3 + 1]]); return hull(pts);
}
function covers(area, p) {
  const n = p.length / 3; let hit = 0; const inside = (x, y) => { let c = false; for (let i = 0, j = area.length - 1; i < area.length; j = i++) { const a = area[i], b = area[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  for (let i = 0; i < n; i++) if (inside(p[i * 3], p[i * 3 + 1])) hit++; return hit >= 0.7 * n;
}

// ---- shapes
let D = null;
function recognizer() {
  if (D) return D; D = new window.DollarRecognizer({ defaultStrokes: false }); const add = (name, l) => D.AddGesture(name, l.map(q => ({ X: q[0] * 100, Y: q[1] * 100 })));
  const poly = { triangle: [[0, -1], [1, 1], [-1, 1]], rtriangle: [[-1, -1], [1, 1], [-1, 1]], quad: [[0, -1], [1, 0], [0, 1], [-1, 0]] }; // quad: diamonds and boxes, told apart by where their corners are
  for (const name in poly) { const c = poly[name], n = c.length; for (let s = 0; s < n; s++) for (const way of [1, -1]) { const l = []; for (let i = 0; i <= n; i++) l.push(c[(s + way * i + 2 * n) % n]); add(name, l); } } // from any corner, either way round
  const ring = []; for (let i = 0; i <= 40; i++) ring.push([Math.cos(i * Math.PI / 20), Math.sin(i * Math.PI / 20)]); add('circle', ring); add('circle', ring.slice().reverse());
  return D;
}
const far = (q, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L)) : 0; return Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy); };
function corners(pts, eps) { // of a closed stroke
  const keep = [0, pts.length - 1], st = [[0, pts.length - 1]]; while (st.length) { const [a, b] = st.pop(); let m = 0, mi = -1; for (let i = a + 1; i < b; i++) { const d = far(pts[i], pts[a], pts[b]); if (d > m) { m = d; mi = i; } } if (m > eps) { keep.push(mi); st.push([a, mi], [mi, b]); } }
  let c = keep.sort((a, b) => a - b).slice(0, -1).map(i => pts[i]); // the end meets the start
  for (let i = 0; i < c.length && c.length > 2;) { const a = c[(i + c.length - 1) % c.length], q = c[i], b = c[(i + 1) % c.length]; if (far(q, a, b) < eps * 1.2 || Math.hypot(q[0] - b[0], q[1] - b[1]) < 2 * eps) { c.splice(i, 1); i = 0; } else i++; }
  return c;
}
function shape(p) {
  const pts = []; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, L = 0;
  for (let i = 0; i < p.length; i += 3) { pts.push([p[i], p[i + 1]]); x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); if (i) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]); }
  const n = pts.length, w = x1 - x0, h = y1 - y0, M = Math.max(w, h); if (n < 8 || M < 40) return null; const a = pts[0], b = pts[n - 1];
  if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.3 * M && Math.min(w, h) > 0.25 * M) {
    const r = recognizer().Recognize(pts.map(q => ({ X: q[0], Y: q[1] })), false); if (r.Name === 'circle' || r.Score < 0.8) return null;
    const c = corners(pts, 0.09 * M).map(q => [(q[0] - x0) / w, (q[1] - y0) / h]), near = (q, u, v) => Math.abs(q[0] - u) < 0.24 && Math.abs(q[1] - v) < 0.24, all = l => c.length === l.length && l.every(m => c.some(q => near(q, m[0], m[1])));
    const t = all([[0.5, 0], [1, 1], [0, 1]]) ? 'triangle' : all([[0, 0], [1, 1], [0, 1]]) ? 'rtriangle' : all([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]) ? 'diamond' : null; return t && { t, x: x0, y: y0, w, h };
  }
  // an arrow in one stroke: a straight shaft to its far end, then the head, close to that end
  let k = 0; pts.forEach((q, i) => { if (Math.hypot(q[0] - a[0], q[1] - a[1]) > Math.hypot(pts[k][0] - a[0], pts[k][1] - a[1]) + 0.5) k = i; }); const S = Math.hypot(pts[k][0] - a[0], pts[k][1] - a[1]); if (S < 50) return null;
  let tip = k; for (let i = 0; i < k; i++) if (Math.hypot(pts[i][0] - pts[k][0], pts[i][1] - pts[k][1]) < 0.1 * S) { tip = i; break; } // the head passes the tip again
  if (pts.slice(0, tip + 1).some(q => far(q, a, pts[tip]) > 0.07 * S + 3)) return null; const T = pts[tip], ux = (T[0] - a[0]) / S, uy = (T[1] - a[1]) / S; let up = 0, down = 0, len = 0;
  for (let i = tip + 1; i < n; i++) { const x = pts[i][0] - T[0], y = pts[i][1] - T[1], back = -(x * ux + y * uy), side = y * ux - x * uy; if (Math.hypot(x, y) > 0.55 * S || back < -0.12 * S) return null; up = Math.max(up, side); down = Math.max(down, -side); len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); }
  return Math.min(up, down) > 0.05 * S && len > 0.3 * S ? { t: 'arrow', x1: a[0], y1: a[1], x2: T[0], y2: T[1] } : null; // a barb on each side of the shaft
}
return { cut, scribble, covers, shape };
})();
