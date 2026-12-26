/* How a pen line looks. The outline comes from perfect-freehand (vendor/, MIT), the library that tldraw's and Excalidraw's pens are built on: one smooth
   shape whose thickness follows the pressure, not a chain of short lines. The screen, pictures and the PDF all use it, so a line is the same everywhere.
   Self-contained: no page, no drawing state. Points are a flat list [x, y, pressure 0-100, …]. */
(() => {
  const Q = 4; // the library leaves out details under about 3 units, so it works on an enlarged copy: small writing keeps its shape
  const opts = { thinning: 0.62, smoothing: 0.62, streamline: 0, simulatePressure: false, last: true };
  // strokes written with tldraw (kind 1: a pen that measures pressure, 2: a mouse or finger): the settings its pen has, so they look the same in a PDF or a small picture
  const wave = t => Math.sin(t * Math.PI / 2), tl = (w, kind) => kind === 1 ? { size: 1 + w * 1.38, thinning: 0.62, streamline: 0.62, smoothing: 0.62, simulatePressure: false, easing: t => t * 0.65 + wave(t) * 0.35, last: true }
    : { size: w * 1.15, thinning: 0.5, streamline: 0.64, smoothing: 0.62, simulatePressure: true, easing: wave, last: true };
  // the line around a stroke of width w: [[x, y], …], closed
  function outline(p, w, kind) {
    if (kind) { const l = []; for (let i = 0; i < p.length; i += 3) l.push([p[i], p[i + 1], p[i + 2] / 100]); return PerfectFreehand.getStroke(l, tl(w, kind)); }
    const pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i] * Q, p[i + 1] * Q, p[i + 2] / 100]);
    const o = PerfectFreehand.getStroke(pts, { ...opts, size: w * Q }); for (const q of o) { q[0] /= Q; q[1] /= Q; } return o;
  }
  // that line as curves through the middles of its sides, given to a pen with moveTo, quadraticCurveTo and closePath
  function trace(o, c) {
    const n = o.length; if (n < 3) return c; const mid = i => { const a = o[i], b = o[(i + 1) % n]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; };
    c.moveTo(...mid(n - 1)); for (let i = 0; i < n; i++) c.quadraticCurveTo(o[i][0], o[i][1], ...mid(i)); c.closePath(); return c;
  }
  // the middle line of a highlighter stroke written with tldraw, steadied as it does: [x, y, pressure, …]
  const steady = (p) => { const l = []; for (let i = 0; i < p.length; i += 3) l.push([p[i], p[i + 1], 0.5]); return PerfectFreehand.getStrokePoints(l, { streamline: 0.5, size: 1, last: true }).flatMap(q => [q.point[0], q.point[1], 50]); };
  const svgPath = (o) => { let d = ''; const f = v => Math.round(v * 100) / 100; trace(o, { moveTo: (x, y) => { d += 'M' + f(x) + ' ' + f(y); }, quadraticCurveTo: (a, b, x, y) => { d += 'Q' + f(a) + ' ' + f(b) + ' ' + f(x) + ' ' + f(y); }, closePath: () => { d += 'Z'; } }); return d; };
  /* Steadies the hand as the points come in, so what is on the page is what is kept, and nothing moves when the pen lifts. The line glides after the pen
     (half the way in GLIDE ms); its end is drawn up to the pen itself. raw: where the pen itself went. px: screen pixels per unit; real: the pen measures pressure. Without it a quick
     line gets thinner, a slow one thicker. */
  const GLIDE = 9, r4 = v => Math.round(v * 4) / 4;
  class Smooth {
    constructor(x, y, pr, t, px, real) { Object.assign(this, { p: [r4(x), r4(y), pr], x, y, pr, t, px, real, pen: [x, y, pr], raw: [x, y, pr] }); }
    add(x, y, pr, t) {
      const dt = Math.max(1, Math.min(40, t - this.t || 0)), d = Math.hypot(x - this.pen[0], y - this.pen[1]) * this.px; this.t = t;
      if (!this.real) { const v = Math.min(1, d / dt / 0.9); pr = this.pen[2] + (100 - 80 * v - this.pen[2]) * Math.min(1, dt / 60); }
      const f = 1 - Math.pow(0.5, dt / GLIDE); this.x += (x - this.x) * f; this.y += (y - this.y) * f; this.pr += (pr - this.pr) * f; this.pen = [x, y, pr]; const w = this.raw; if (Math.hypot(x - w[w.length - 3], y - w[w.length - 2]) * this.px >= 0.8) w.push(x, y, pr);
      const p = this.p, n = p.length; if (Math.hypot(this.x - p[n - 3], this.y - p[n - 2]) * this.px >= 0.8) p.push(r4(this.x), r4(this.y), Math.round(this.pr));
    }
    // the stroke as it is now, up to the pen
    line() { const p = this.p, n = p.length, x = r4(this.pen[0]), y = r4(this.pen[1]); return Math.hypot(x - p[n - 3], y - p[n - 2]) * this.px < 0.8 ? p : p.concat(x, y, Math.round(this.pr)); }
  }
  window.NBInkLine = { outline, trace, steady, svgPath, Smooth };
})();
