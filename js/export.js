/* Export: a note leaving the notebook. PDF of typed notes and of handwritten pages, LaTeX (one file, or a zip with its pictures), and copying to the clipboard.
   It reads the open note and never changes it. app.js calls NBExport(host) once. All it uses of the notebook is listed first; app.js reaches only
   what is returned at the end. Bringing LaTeX in is js/import.js. Test: tests/modules.test.js. */
window.NBExport = function (NBH) {
'use strict';
const C = window.AnnCore;
// small helpers
const { esc, STY_HEX, STY_SZ, clone, lsGet, lsSet, km, frozen } = NBH;
// the open note, undo
const { KINDS, MARKS, state } = NBH;
// messages, menus and dialogs
const { toast, tile, modal } = NBH;
// the open note: text as shown, numbering
const { ordered, computeNums, plain } = NBH;
// math
const { mathBlockTex } = NBH;
// notes and blocks
const { rowsOf, codeHtml, imgSrc, viewHidden, stopEdit } = NBH;
// drawing
const { SHP, shpGeo, HL_COLORS, sPts, BOXY, LINEY, lblHtml, hexRgb, Ink, isInkDoc } = NBH;
// import, made later, so read when needed: NBH.texSigOf


// ---- export the handwritten pages as a PDF (for handing in homework)
const PDF_SIZES = { letter: ['US Letter (8.5 × 11 in)', 612, 792], a4: ['A4 (210 × 297 mm)', 595.28, 841.89], legal: ['US Legal (8.5 × 14 in)', 612, 1008], a5: ['A5 (148 × 210 mm)', 419.53, 595.28], fit: ['Same shape as the note pages', 0, 0], orig: ['Same size as each page (PDF printouts keep their own size)', 0, 0] };
// where a note page goes on a PDF page: W×H in points, the page drawn w×h at (x, yTop from the bottom)
function pdfPageBox(iw, ih, o, pt) {
  if (o.size === 'orig') { const W = pt ? pt[0] : iw * 612 / 850, H = pt ? pt[1] : ih * 612 / 850; return { W, H, w: W, h: H, x: 0, yTop: H }; }
  let W, H; if (o.size === 'fit') { W = 612; H = 612 * ih / iw; } else { W = PDF_SIZES[o.size][1]; H = PDF_SIZES[o.size][2]; }
  const land = o.ori === 'landscape' || (o.ori === 'auto' && iw > ih); if (o.size !== 'fit' && land !== W > H) [W, H] = [H, W];
  const mar = o.size === 'fit' ? 0 : o.mar; const aw = W - 2 * mar, ah = H - 2 * mar; let w = aw, h = w * ih / iw; if (h > ah) { h = ah; w = h * iw / ih; }
  return { W, H, w, h, x: (W - w) / 2, yTop: H - mar };
}
function parseRange(t, n) { t = String(t || '').trim(); if (!t || /^all$/i.test(t)) return [...Array(n).keys()]; const out = new Set(); for (const part of t.split(/[,\s]+/)) { const m = part.match(/^(\d+)(?:\s*[-–]\s*(\d+))?$/); if (!m) continue; let a = +m[1], b = m[2] ? +m[2] : a; if (a > b) [a, b] = [b, a]; for (let i = a; i <= b; i++) if (i >= 1 && i <= n) out.add(i - 1); } return [...out].sort((a, b) => a - b); }
function makePdf(pages) {
  const enc = new TextEncoder(); const parts = []; let len = 0; const offs = [];
  const push = x => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const f = v => (Math.round(v * 100) / 100).toString();
  push('%PDF-1.4\n%âãÏÓ\n');
  const N = 3 + pages.length * 3;
  offs[1] = len; push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  offs[2] = len; push('2 0 obj\n<< /Type /Pages /Kids [' + pages.map((p, i) => (3 + 3 * i) + ' 0 R').join(' ') + '] /Count ' + pages.length + ' >>\nendobj\n');
  pages.forEach((p, i) => {
    const po = 3 + 3 * i, co = po + 1, io = po + 2;
    offs[po] = len; push(po + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + f(p.W) + ' ' + f(p.H) + '] /Resources << /XObject << /Im' + i + ' ' + io + ' 0 R >> >> /Contents ' + co + ' 0 R >>\nendobj\n');
    const cs = 'q\n' + f(p.w) + ' 0 0 ' + f(p.h) + ' ' + f(p.x) + ' ' + f(p.y) + ' cm\n/Im' + i + ' Do\nQ\n';
    offs[co] = len; push(co + ' 0 obj\n<< /Length ' + enc.encode(cs).length + ' >>\nstream\n' + cs + 'endstream\nendobj\n');
    offs[io] = len; push(io + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + p.iw + ' /Height ' + p.ih + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + p.jpg.length + ' >>\nstream\n'); push(p.jpg); push('\nendstream\nendobj\n');
  });
  const xo = len; let x = 'xref\n0 ' + N + '\n0000000000 65535 f \n'; for (let i = 1; i < N; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + 'trailer\n<< /Size ' + N + ' /Root 1 0 R >>\nstartxref\n' + xo + '\n%%EOF\n');
  return new Blob(parts, { type: 'application/pdf' });
}
async function pageJpeg(ink, keepBg) {
  const W0 = ink.w || 850; const sc = Math.min(2.5, 1700 / W0); const src = await Ink.png(ink, sc, { keepBg, canvas: true });
  const c = document.createElement('canvas'); c.width = src.width; c.height = src.height;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0); src.width = src.height = 0;
  const iw = c.width, ih = c.height; const jb = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85)); c.width = c.height = 0; return { jpg: new Uint8Array(await jb.arrayBuffer()), iw, ih };
}
// the dialogs' second half: how the page looks and the file's name, closed until wanted, then the message and the buttons in one row
const pdfFoot = (rows, nm) => '<details class="pxp"><summary>Page</summary>' + rows + '<label class="pxr"><span>File name</span><input data-p="name" value="' + esc(nm) + '"></label></details>' +
  '<div class="pxf"><div class="pxst hint" role="status"></div><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-p="go">Save PDF</button></div></div>';
const pxCheck = (k, l, on, t) => '<label' + (t ? ' title="' + t + '"' : '') + '><input type="checkbox" data-p="' + k + '"' + (on ? ' checked' : '') + '> ' + l + '</label>';
function exportInkPdf() {
  const m0 = state.docs.get(state.docId) || {}; const pages = ordered().filter(b => b.type === 'page');
  if (!pages.length) { toast('No pages yet'); return; }
  const last = (() => { try { return JSON.parse(lsGet('nb.pdfopts') || '{}'); } catch (e) { return {}; } })();
  if (pages.some(b => b.ink && b.ink.img) && !last.v2) last.size = 'orig'; // PDF printouts in this note: keep their page size unless you chose otherwise since
  const nm = ((m0.title || 'Handwritten notes').replace(/\//g, '-').replace(/[\\/:*?"<>|]+/g, '').trim() || 'notes');
  const m = modal('<div class="pdfx"><b>Save as PDF</b>' +
    '<label class="pxr"><span>Pages</span><input data-p="range" placeholder="All ' + pages.length + ', or 1-3, 5"></label>' +
    '<div class="pxk">' + pxCheck('bg', 'Ruled lines', last.bg) + pxCheck('skip', 'Skip empty pages', last.skip !== false) + '</div>' + pdfFoot(
    '<label class="pxr"><span>Page size</span><select data-p="size">' + Object.entries(PDF_SIZES).map(([k, v]) => '<option value="' + k + '"' + ((last.size || 'letter') === k ? ' selected' : '') + '>' + v[0] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Margins</span><select data-p="mar">' + [['0', 'None'], ['18', 'Small (¼ in)'], ['36', 'Normal (½ in)'], ['54', 'Wide (¾ in)']].map(x => '<option value="' + x[0] + '"' + (String(last.mar != null ? last.mar : 18) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Orientation</span><select data-p="ori">' + [['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']].map(x => '<option value="' + x[0] + '"' + ((last.ori || 'auto') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Quality</span><select data-p="mode"><option value="vector"' + (last.mode !== 'image' ? ' selected' : '') + '>Sharp</option><option value="image"' + (last.mode === 'image' ? ' selected' : '') + '>Picture</option></select></label>', nm));
  const q = s => m.querySelector('[data-p="' + s + '"]');
  const own = () => { const f = q('size').value === 'orig' || q('size').value === 'fit'; q('mar').disabled = f; q('ori').disabled = f; q('mar').title = q('ori').title = f ? 'Not needed: each page keeps its own size' : ''; }; q('size').addEventListener('change', own); own();
  q('go').addEventListener('click', async () => {
    const o = { size: q('size').value, mar: +q('mar').value, ori: q('ori').value, bg: q('bg').checked, skip: q('skip').checked, mode: q('mode').value }; lsSet('nb.pdfopts', JSON.stringify(Object.assign({ v2: 1 }, o)));
    let idx = parseRange(q('range').value, pages.length); if (o.skip) idx = idx.filter(i => Ink.has(pages[i].ink));
    if (!idx.length) { m.querySelector('.pxst').textContent = 'No pages to save — check the page range.'; return; }
    const go = q('go'); go.disabled = true; const st = m.querySelector('.pxst'); const out = [];
    try {
      if (o.mode !== 'image') { const blob = await makeVectorPdf(idx.map(i => Ink.data(pages[i])), o, n => { st.textContent = 'Drawing page ' + (n + 1) + ' of ' + idx.length + '…'; }); const fn = (q('name').value.trim() || nm).replace(/\.pdf$/i, '') + '.pdf'; m.remove(); await saveFile(fn, blob); return; }
      for (let n = 0; n < idx.length; n++) {
        st.textContent = 'Drawing page ' + (n + 1) + ' of ' + idx.length + '…'; await new Promise(r => setTimeout(r, 0));
        const ink = Ink.data(pages[idx[n]]); const im = await pageJpeg(ink, o.bg);
        const bx = pdfPageBox(im.iw, im.ih, o, ink.pt);
        out.push(Object.assign(im, { W: bx.W, H: bx.H, w: bx.w, h: bx.h, x: bx.x, y: bx.yTop - bx.h }));
      }
      st.textContent = 'Saving…'; const blob = makePdf(out);
      const fn = (q('name').value.trim() || nm).replace(/\.pdf$/i, '') + '.pdf'; m.remove(); await saveFile(fn, blob);
    } catch (e) { st.textContent = 'Couldn’t make the PDF: ' + ((e && e.message) || e); go.disabled = false; }
  });
}

// ---- vector PDF (like Xournal): ink as real curves, text as real text, math as sharp images with a hidden text layer
async function deflateBytes(u8) {
  if (typeof CompressionStream === 'undefined') return null;
  const cs = new CompressionStream('deflate'); const w = cs.writable.getWriter(); w.write(u8); w.close();
  return new Uint8Array(await new Response(cs.readable).arrayBuffer());
}
class PdfW {
  constructor() { this.objs = []; this.enc = new TextEncoder(); }
  ref() { this.objs.push(null); return this.objs.length; }
  set(n, dict, stream) { this.objs[n - 1] = { dict, stream }; return n; }
  add(dict, stream) { return this.set(this.ref(), dict, stream); }
  async addStream(dict, data, raw) { // data: string or Uint8Array; compressed unless raw
    let u8 = typeof data === 'string' ? this.enc.encode(data) : data; let filt = '';
    if (!raw) { const z = await deflateBytes(u8); if (z && z.length < u8.length) { u8 = z; filt = ' /Filter /FlateDecode'; } }
    return this.add(dict.replace(/>>\s*$/, filt + ' >>'), u8);
  }
  blob(root) {
    const parts = []; let len = 0; const offs = []; const push = x => { const b = typeof x === 'string' ? this.enc.encode(x) : x; parts.push(b); len += b.length; };
    push('%PDF-1.5\n%âãÏÓ\n');
    this.objs.forEach((o, i) => { offs[i + 1] = len; if (o.stream) { push((i + 1) + ' 0 obj\n' + o.dict.replace(/>>\s*$/, ' /Length ' + o.stream.length + ' >>') + '\nstream\n'); push(o.stream); push('\nendstream\nendobj\n'); } else push((i + 1) + ' 0 obj\n' + o.dict + '\nendobj\n'); });
    const N = this.objs.length + 1; const xo = len; let x = 'xref\n0 ' + N + '\n0000000000 65535 f \n'; for (let i = 1; i < N; i++) x += String(offs[i]).padStart(10, '0') + ' 00000 n \n';
    push(x + 'trailer\n<< /Size ' + N + ' /Root ' + root + ' 0 R >>\nstartxref\n' + xo + '\n%%EOF\n');
    return new Blob(parts, { type: 'application/pdf' });
  }
}
const PF = (v) => { const r = Math.round(v * 100) / 100; return Object.is(r, -0) ? '0' : String(r); };
function pdfRgb(c, alphaOnWhite) { let [r, g, b] = typeof hexRgb === 'function' ? hexRgb(c || '#1B2430') : [27, 36, 48]; if (alphaOnWhite != null) { r = 255 - (255 - r) * alphaOnWhite; g = 255 - (255 - g) * alphaOnWhite; b = 255 - (255 - b) * alphaOnWhite; } return PF(r / 255) + ' ' + PF(g / 255) + ' ' + PF(b / 255); }
const WINANSI = { '€': 128, '‚': 130, 'ƒ': 131, '„': 132, '…': 133, '†': 134, '‡': 135, 'ˆ': 136, '‰': 137, 'Š': 138, '‹': 139, 'Œ': 140, 'Ž': 142, '‘': 145, '’': 146, '“': 147, '”': 148, '•': 149, '–': 150, '—': 151, '˜': 152, '™': 153, 'š': 154, '›': 155, 'œ': 156, 'ž': 158, 'Ÿ': 159 };
function winAnsi(t) { let out = ''; for (const ch of t) { const c = ch.codePointAt(0); let b = (c >= 32 && c < 127) || (c >= 160 && c <= 255) ? c : WINANSI[ch]; if (b == null) return null; if (ch === '(' || ch === ')' || ch === '\\') out += '\\' + ch; else out += b < 128 ? ch : '\\' + b.toString(8).padStart(3, '0'); } return out; }
function winAnsiLossy(t) { let out = ''; for (const ch of t) { const w = winAnsi(ch); out += w == null ? '?' : w; } return out; }
// SVG path (absolute M L C Q Z, as the drawing code produces) → PDF path operators
function svgToPdfPath(d) {
  const tk = String(d).match(/[MLCQZHVmlcqzhv]|-?\d*\.?\d+(?:e-?\d+)?/g) || []; let i = 0, cmd = '', out = '', cx = 0, cy = 0, sx = 0, sy = 0; const n = () => +tk[i++];
  while (i < tk.length) {
    if (/[A-Za-z]/.test(tk[i])) cmd = tk[i++];
    if (cmd === 'M') { cx = n(); cy = n(); sx = cx; sy = cy; out += PF(cx) + ' ' + PF(cy) + ' m '; cmd = 'L'; }
    else if (cmd === 'L') { cx = n(); cy = n(); out += PF(cx) + ' ' + PF(cy) + ' l '; }
    else if (cmd === 'H') { cx = n(); out += PF(cx) + ' ' + PF(cy) + ' l '; }
    else if (cmd === 'V') { cy = n(); out += PF(cx) + ' ' + PF(cy) + ' l '; }
    else if (cmd === 'C') { const a = [n(), n(), n(), n(), n(), n()]; out += a.map(PF).join(' ') + ' c '; cx = a[4]; cy = a[5]; }
    else if (cmd === 'Q') { const qx = n(), qy = n(), x = n(), y = n(); out += [cx + 2 / 3 * (qx - cx), cy + 2 / 3 * (qy - cy), x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y].map(PF).join(' ') + ' c '; cx = x; cy = y; }
    else if (cmd === 'Z' || cmd === 'z') { out += 'h '; cx = sx; cy = sy; if (i < tk.length && !/[A-Za-z]/.test(tk[i])) i++; }
    else i++;
  }
  return out;
}
// one handwritten stroke → PDF curves (the same shape as on the screen, js/inkline.js)
function strokePdf(s) {
  let p = sPts(s); if (s.tl && s.t === 'hl' && p.length > 6) p = window.NBInkLine.steady(p); const n = p.length / 3; if (!n) return '';
  const X = i => p[i * 3], Y = i => p[i * 3 + 1], MX = i => (p[i * 3] + p[i * 3 + 3]) / 2, MY = i => (p[i * 3 + 1] + p[i * 3 + 4]) / 2;
  if (n === 1) { const r = Math.max(0.6, s.w * (0.5 + p[2] / 100)) / 2, k = 0.5523 * r, x = X(0), y = Y(0); return pdfRgb(s.c) + ' rg ' + [x + r, y, 'm', x + r, y + k, x + k, y + r, x, y + r, 'c', x - k, y + r, x - r, y + k, x - r, y, 'c', x - r, y - k, x - k, y - r, x, y - r, 'c', x + k, y - r, x + r, y - k, x + r, y, 'c'].map(v => typeof v === 'number' ? PF(v) : v).join(' ') + ' f\n'; }
  if (s.t === 'hl') { let o = pdfRgb(s.c) + ' RG ' + PF(s.w) + ' w ' + PF(X(0)) + ' ' + PF(Y(0)) + ' m '; if (n === 2) o += PF(X(1)) + ' ' + PF(Y(1)) + ' l '; else { o += PF(MX(0)) + ' ' + PF(MY(0)) + ' l '; for (let i = 1; i < n - 1; i++) { const q = [X(i), Y(i)], a = [MX(i - 1), MY(i - 1)], b = [MX(i), MY(i)]; o += [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1]), b[0] + 2 / 3 * (q[0] - b[0]), b[1] + 2 / 3 * (q[1] - b[1]), b[0], b[1]].map(PF).join(' ') + ' c '; } o += PF(X(n - 1)) + ' ' + PF(Y(n - 1)) + ' l '; } return o + 'S\n'; }
  let o = pdfRgb(s.c) + ' rg ', x0, y0; const put = (...a) => { o += a.map(PF).join(' '); };
  window.NBInkLine.trace(window.NBInkLine.outline(p, s.w, s.tl), { moveTo(x, y) { put(x, y); o += ' m '; x0 = x; y0 = y; }, quadraticCurveTo(a, b, x, y) { put(x0 + 2 / 3 * (a - x0), y0 + 2 / 3 * (b - y0), x + 2 / 3 * (a - x), y + 2 / 3 * (b - y), x, y); o += ' c '; x0 = x; y0 = y; }, closePath() { o += 'h '; } });
  return o + 'f\n';
}
// label text: plain words → real PDF text; anything with math / formatting / unusual characters → a sharp image (+ hidden searchable text)
let PDF_KCSS = null, PDF_KP = null;
const pdfKatexCss = () => PDF_KP || (PDF_KP = pdfKatexCss0().catch(e => { PDF_KP = null; throw navigator.onLine === false ? new Error('Go online once to make PDFs.') : e; }));
async function pdfKatexCss0() {
  if (PDF_KCSS) return PDF_KCSS;
  const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error('The math fonts didn’t load.'); return r; };
  const at = new URL('css/katex.css', document.baseURI), css = await (await get(at)).text(); // (the pictures are drawn on their own: they need the math fonts and rules inside them)
  await Promise.all([...document.fonts].filter(f => /KaTeX/.test(f.family)).map(f => f.load().catch(() => {}))); // and the page needs them too, or the first formulas are measured in another font
  const m = css.match(/@font-face\{[^}]*\}/g) || []; let fontCss = '';
  await Promise.all(m.map(async ff => { const u = (ff.match(/url\(([^)]+)\)/) || [])[1]; if (!u) return; const b = await (await get(new URL(u.replace(/["']/g, ''), at))).blob(); const d = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); fontCss += ff.replace(/url\([^)]+\)/, 'url(' + d + ')'); }));
  const katexRules = css.replace(/@font-face\{[^}]*\}/g, '').match(/[^{}]*\.katex[^{}]*\{[^{}]*\}/g) || [];
  PDF_KCSS = fontCss + katexRules.join('') + '.dl{font-family:"Source Serif 4",Georgia,serif;line-height:1.25;box-sizing:border-box}.dl p{margin:0}.dl ul,.dl ol{margin:0;padding-left:1.1em}.dl-b{display:flex;align-items:center;justify-content:center;text-align:center;padding:2px 4px}';
  return PDF_KCSS;
}
async function labelImage(text, w, h, fs, color, kind) {
  const S = 4; const css = await pdfKatexCss();
  const tmp = document.createElement('div'); tmp.className = 'drawbox'; tmp.style.cssText = 'position:fixed;left:-99999px;top:0;width:' + w + 'px;background:none';
  tmp.innerHTML = '<div class="dl ' + (kind === 'b' ? 'dl-b' : 'dl-t') + '" style="width:' + w + 'px;' + (h ? 'height:' + h + 'px;' : '') + 'font-size:' + fs + 'px;color:' + color + '">' + lblHtml(text) + '</div>';
  document.body.appendChild(tmp); const H = Math.ceil(h || tmp.firstChild.offsetHeight + 4); const inner = tmp.firstChild.outerHTML; tmp.remove();
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (w * S) + '" height="' + (H * S) + '"><foreignObject width="' + (w * S) + '" height="' + (H * S) + '"><div xmlns="http://www.w3.org/1999/xhtml" style="transform:scale(' + S + ');transform-origin:0 0;width:' + w + 'px"><style>' + css + '</style>' + inner.replace(/<br>/g, '<br/>') + '</div></foreignObject></svg>';
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); // a data: URL keeps the canvas readable (a blob: URL would taint it)
  try {
    const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const c = document.createElement('canvas'); c.width = w * S; c.height = H * S; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height).data; // throws if the browser treats it as cross-origin
    // keep only the coverage (alpha): the colour is one flat colour, set separately → far smaller files
    const CW = c.width, CH = c.height; let x0 = CW, y0 = CH, x1 = -1, y1 = -1;
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) if (d[(y * CW + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return null;
    x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(CW - 1, x1 + 1); y1 = Math.min(CH - 1, y1 + 1);
    const pw = x1 - x0 + 1, ph = y1 - y0 + 1, rowB = Math.ceil(pw / 2); const out = new Uint8Array(ph * (rowB + 1));
    for (let y = 0; y < ph; y++) { const o = y * (rowB + 1); out[o] = 2; for (let x = 0; x < pw; x++) { const a = d[((y + y0) * CW + x + x0) * 4 + 3] >> 4; if (x & 1) out[o + 1 + (x >> 1)] |= a; else out[o + 1 + (x >> 1)] = a << 4; } }
    // PNG "Up" predictor (each row stored as the difference from the row above) → compresses much better
    for (let y = ph - 1; y > 0; y--) { const o = y * (rowB + 1), p0 = (y - 1) * (rowB + 1); for (let b = 1; b <= rowB; b++) out[o + b] = (out[o + b] - out[p0 + b]) & 255; }
    return { al: out, pw, ph, rowB, ox: x0 / S, oy: y0 / S, w: pw / S, h: ph / S, boxH: H };
  } catch (e) { return null; }
}
function measureLines(text, maxW, fs, bold) {
  const cv = measureLines.c || (measureLines.c = document.createElement('canvas').getContext('2d')); cv.font = (bold ? 'bold ' : '') + fs + 'px "Times New Roman", "Liberation Serif", Times, serif';
  const lines = []; for (const para of String(text).split('\n')) { let cur = ''; for (const w of para.split(/\s+/)) { const t = cur ? cur + ' ' + w : w; if (cur && cv.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t; } lines.push(cur); }
  return lines.map(l => ({ t: l, w: cv.measureText(l).width }));
}
function isPlainLabel(t) { try { const ns = C.parseInline(String(t).replace(/\n/g, ' ')); return ns.every(n => n.t === 'text') && !/[$\\^_*`=]/.test(t) && winAnsi(t.replace(/\n/g, ' ')) != null; } catch (e) { return false; } }
async function inkPagePdf(pdf, ink, place, opts, res) {
  // place: {x, yTop, s} — ink units → points; returns content stream text
  const W0 = ink.w || 850, H0 = ink.h || 1100; let o = 'q ' + PF(place.s) + ' 0 0 ' + PF(-place.s) + ' ' + PF(place.x) + ' ' + PF(place.yTop) + ' cm 0 0 ' + W0 + ' ' + H0 + ' re W n 1 J 1 j\n';
  // printout background
  if (ink.img) { try { const e = Ink.imgFor(ink.img); await e.p; const b = await (await fetch(e.img.src)).blob(); let bytes = new Uint8Array(await b.arrayBuffer()), iw = e.img.naturalWidth, ih = e.img.naturalHeight; if (!(bytes[0] === 0xFF && bytes[1] === 0xD8)) { const c = document.createElement('canvas'); c.width = iw; c.height = ih; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, iw, ih); x.drawImage(e.img, 0, 0); bytes = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer()); }
    const nm = 'Im' + (res.n++); res.x[nm] = pdf.add('<< /Type /XObject /Subtype /Image /Width ' + iw + ' /Height ' + ih + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>', bytes); const dh = Math.min(H0, (ink.ih || H0) * W0 / W0); o += 'q ' + W0 + ' 0 0 ' + PF(-dh) + ' 0 ' + PF(dh) + ' cm /' + nm + ' Do Q\n'; } catch (e) {} if (ink.text) o += 'q BT 3 Tr /F1 9 Tf 1 0 0 -1 8 20 Tm (' + winAnsiLossy(String(ink.text).replace(/\s+/g, ' ').slice(0, 4000)) + ') Tj ET Q\n'; }
  else if (opts.bg && (ink.bg === 'lines' || ink.bg === 'grid')) {
    const step = W0 === 850 ? 34 : 32; o += '0.6 w ' + pdfRgb('#2F5D8A', ink.bg === 'grid' ? 0.13 : 0.17) + ' RG ';
    for (let y = step * (W0 === 850 ? 2.5 : 1); y < H0; y += step) o += '0 ' + PF(y) + ' m ' + W0 + ' ' + PF(y) + ' l ';
    if (ink.bg === 'grid') for (let x = step; x < W0; x += step) o += PF(x) + ' 0 m ' + PF(x) + ' ' + H0 + ' l ';
    o += 'S\n'; if (ink.bg === 'lines' && W0 === 850) o += pdfRgb('#B3261E', 0.22) + ' RG 70 0 m 70 ' + H0 + ' l S\n';
  }
  // pictures lie on the paper; drawn again as JPEG, so a photo is the right way up
  for (const s of Ink.pics(ink)) try {
    const e = Ink.imgFor(s.img); await e.p; if (!e.ok) continue; let ref = res.cache['pic|' + s.img];
    if (!ref) { const c = document.createElement('canvas'), iw = c.width = e.img.naturalWidth || Math.round(s.w * 2), ih = c.height = e.img.naturalHeight || Math.round(s.h * 2), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, iw, ih); x.drawImage(e.img, 0, 0, iw, ih);
      ref = res.cache['pic|' + s.img] = pdf.add('<< /Type /XObject /Subtype /Image /Width ' + iw + ' /Height ' + ih + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>', new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.92))).arrayBuffer())); }
    const nm = 'Im' + (res.n++); res.x[nm] = ref; o += 'q ' + PF(s.w) + ' 0 0 ' + PF(-s.h) + ' ' + PF(s.x) + ' ' + PF(s.y + s.h) + ' cm /' + nm + ' Do Q\n';
  } catch (e) {}
  // highlighter first (under the ink), then pen
  const strokes = ink.strokes || [];
  for (const s of strokes) if (s.t === 'hl') o += '/' + (HL_COLORS.includes(s.c) ? 'GH1' : 'GH2') + ' gs ' + strokePdf(s) + '/GN gs\n';
  for (const s of strokes) if (s.t !== 'hl') o += strokePdf(s);
  // shapes, lines, tables
  const map = Ink.shapeMap(ink); const labels = [];
  for (const s of ink.shapes || []) {
    const sw = s.sw || 3; const c = s.c || '#1B2430';
    if (s.t === 'tbl') { Ink.tblFix(s); if (s.head) o += pdfRgb(c, 0.12) + ' rg ' + [s.x, s.y, s.w, s.h / s.rows].map(PF).join(' ') + ' re f '; if (s.fill) o += pdfRgb(c, 0.12) + ' rg ' + [s.x, s.y, s.w, s.h].map(PF).join(' ') + ' re f '; o += pdfRgb(c) + ' RG ' + PF(sw) + ' w ' + [s.x, s.y, s.w, s.h].map(PF).join(' ') + ' re S ' + PF(Math.max(1, sw * 0.6)) + ' w ';
      for (let i = 1; i < s.rows; i++) o += PF(s.x) + ' ' + PF(s.y + i * s.h / s.rows) + ' m ' + PF(s.x + s.w) + ' ' + PF(s.y + i * s.h / s.rows) + ' l '; for (let j = 1; j < s.cols; j++) o += PF(s.x + j * s.w / s.cols) + ' ' + PF(s.y) + ' m ' + PF(s.x + j * s.w / s.cols) + ' ' + PF(s.y + s.h) + ' l '; o += 'S\n';
      for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) if (s.cells[i][j]) { const r = Ink.cellRect(s, i, j); labels.push({ t: s.cells[i][j], x: r.x + 4, y: r.y + 2, w: r.w - 8, h: r.h - 4, fs: s.fs || 20, c: '#1B2430', k: 'b', bold: s.head && i === 0 }); }
      continue; }
    const geo = SHP[s.t] ? shpGeo(s) : null;
    if (geo) { (geo.d || []).forEach((d, i) => { const path = svgToPdfPath(d); if (i === 0 && s.fill && !geo.open) o += pdfRgb(c, 0.12) + ' rg ' + path + 'f\n'; o += pdfRgb(c) + ' RG ' + PF(sw) + ' w ' + (s.dash ? '[' + PF(sw * 3) + ' ' + PF(sw * 2.5) + '] 0 d ' : '') + path + 'S' + (s.dash ? ' [] 0 d' : '') + '\n'; }); }
    if (LINEY.has(s.t)) { const L = Ink.lineGeo(s, map); o += pdfRgb(c) + ' RG ' + PF(sw) + ' w ' + (s.dash ? '[' + PF(sw * 3) + ' ' + PF(sw * 2.5) + '] 0 d ' : '') + svgToPdfPath(L.d) + 'S' + (s.dash ? ' [] 0 d' : '') + '\n';
      const head = (from, to) => { const hp = Ink.headPath(from, to, sw); o += hp.map((q, i) => PF(q[0]) + ' ' + PF(q[1]) + (i ? ' l ' : ' m ')).join('') + 'S\n'; };
      if (s.t === 'arrow') { head(L.endFrom, L.b); if (s.both) head(L.startFrom, L.a); }
      if (s.txt) { const fs = (s.fs || 22) * 0.9; labels.push({ t: s.txt, x: L.mid[0] - 160, y: L.mid[1] - fs * 1.3 - 4, w: 320, h: 0, fs, c, k: 'a' }); } continue; }
    if (s.txt && BOXY.has(s.t)) { const r = s.t === 'text' ? { x: s.x, y: s.y, w: s.w, h: 0 } : Ink.textRect(s); labels.push({ t: s.txt, x: r.x, y: r.y, w: r.w, h: r.h, fs: s.fs || 22, c: s.t === 'text' ? c : '#1B2430', k: s.t === 'text' ? 't' : 'b' }); }
  }
  // labels
  for (const L of labels) {
    const plain0 = String(L.t).trim(); if (!plain0) continue;
    const img = opts.mathImages !== false && !isPlainLabel(plain0) ? await labelImage(plain0, Math.max(20, L.w), L.k === 'b' ? L.h : 0, L.fs, L.c, L.k === 'b' ? 'b' : 't') : null;
    if (img) {
      const key = plain0 + '|' + L.w + '|' + L.h + '|' + L.fs + '|' + L.c + '|' + L.k; let ref = res.cache[key];
      if (!ref) {
        const sm = await pdf.addStream('<< /Type /XObject /Subtype /Image /Width ' + img.pw + ' /Height ' + img.ph + ' /ColorSpace /DeviceGray /BitsPerComponent 4 /DecodeParms << /Predictor 12 /Colors 1 /BitsPerComponent 4 /Columns ' + img.pw + ' >> >>', img.al);
        const rgb = hexRgb(L.c || '#1B2430'); ref = res.cache[key] = pdf.add('<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ' + sm + ' 0 R >>', new Uint8Array(rgb));
      }
      const nm = 'Im' + (res.n++); res.x[nm] = ref;
      const y0 = L.k === 'a' ? L.y + (L.fs * 1.3 + 4) - img.boxH / 2 : L.y;
      o += 'q ' + PF(img.w) + ' 0 0 ' + PF(-img.h) + ' ' + PF(L.x + img.ox) + ' ' + PF(y0 + img.oy + img.h) + ' cm /' + nm + ' Do Q\n';
      // invisible text so the PDF is searchable / copyable
      const lines = measureLines(plain0.replace(/\$/g, ''), L.w, L.fs * 0.8); o += 'q BT 3 Tr /F1 ' + PF(L.fs * 0.8) + ' Tf '; lines.forEach((ln, i) => { o += '1 0 0 -1 ' + PF(L.x) + ' ' + PF(y0 + (i + 1) * L.fs * 1.1) + ' Tm (' + winAnsiLossy(ln.t) + ') Tj '; }); o += 'ET Q\n';
      continue;
    }
    const txt = plain(plain0); const lines = measureLines(txt, L.w - (L.k === 'b' ? 8 : 0), L.fs, L.bold); const lh = L.fs * 1.25;
    let y = L.k === 'b' ? L.y + L.h / 2 - lines.length * lh / 2 + L.fs * 0.95 : L.k === 'a' ? L.y + L.fs : L.y + L.fs * 1.0;
    o += 'BT 0 Tr ' + pdfRgb(L.c) + ' rg /' + (L.bold ? 'F2' : 'F1') + ' ' + PF(L.fs) + ' Tf ';
    for (const ln of lines) { const x = L.k === 't' ? L.x : L.x + (L.w - ln.w) / 2; o += '1 0 0 -1 ' + PF(x) + ' ' + PF(y) + ' Tm (' + winAnsiLossy(ln.t) + ') Tj '; y += lh; }
    o += 'ET\n';
  }
  return o + 'Q\n';
}
async function makeVectorPdf(pages, o, onProg) {
  const pdf = new PdfW(); const catalog = pdf.ref(), pagesRef = pdf.ref();
  const F1 = pdf.add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Roman /Encoding /WinAnsiEncoding >>'), F2 = pdf.add('<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold /Encoding /WinAnsiEncoding >>');
  const GH1 = pdf.add('<< /Type /ExtGState /CA 0.55 /ca 0.55 /BM /Multiply >>'), GH2 = pdf.add('<< /Type /ExtGState /CA 0.32 /ca 0.32 /BM /Multiply >>'), GN = pdf.add('<< /Type /ExtGState /CA 1 /ca 1 /BM /Normal >>');
  const kids = []; const docCache = {};
  for (let n = 0; n < pages.length; n++) {
    if (onProg) onProg(n); await new Promise(r => setTimeout(r, 0));
    const ink = pages[n]; const iw = ink.w || 850, ih = ink.h || 1100;
    const { W, H, w, x: bx, yTop } = pdfPageBox(iw, ih, o, ink.pt);
    const res = { n: 0, x: {}, cache: docCache }; const content = await inkPagePdf(pdf, ink, { x: bx, yTop, s: w / iw }, o, res);
    const cs = await pdf.addStream('<< >>', content);
    kids.push(pdf.add('<< /Type /Page /Parent ' + pagesRef + ' 0 R /MediaBox [0 0 ' + PF(W) + ' ' + PF(H) + '] /Resources << /Font << /F1 ' + F1 + ' 0 R /F2 ' + F2 + ' 0 R >> /ExtGState << /GH1 ' + GH1 + ' 0 R /GH2 ' + GH2 + ' 0 R /GN ' + GN + ' 0 R >> /XObject << ' + Object.entries(res.x).map(([k, v]) => '/' + k + ' ' + v + ' 0 R').join(' ') + ' >> >> /Contents ' + cs + ' 0 R >>'));
  }
  pdf.set(pagesRef, '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>');
  pdf.set(catalog, '<< /Type /Catalog /Pages ' + pagesRef + ' 0 R >>');
  return pdf.blob(catalog);
}

// ---------------------------------------------------------------- typed notes → PDF (real text like a word processor; math as sharp, compact images)
const NPDF_COL = { def: '#2F6F9F', thm: '#34495E', prop: '#34495E', lem: '#34495E', cor: '#34495E', conj: '#34495E', claim: '#34495E', ex: '#2E7D32', pencil: '#2E7D32', warn: '#B3261E', fix: '#B3261E', rmk: '#6B7682', intu: '#6B7682', motiv: '#9A6200', proof: '#6B7682', sum: '#34495E', read: '#2F5D8A', ask: '#B85F00', prob: '#2F5D8A', sol: '#2F5D8A' };
const NPDF_HEAVY = new Set(['def', 'thm', 'prop', 'lem', 'cor', 'conj', 'prob']);
const NPDF_HL = { yellow: '#FCE38A', green: '#C3E8B5', g: '#C3E8B5', pink: '#FBC4D6', p: '#FBC4D6', blue: '#C4DEFA', b: '#C4DEFA', y: '#FCE38A' };
const NPDF_INK = '#1B2430';
function nFontKey(st) { return st.code ? 'c' : st.b && st.i ? 'bi' : st.b ? 'b' : st.i ? 'i' : 'r'; }
const NFONT_PDF = { r: 'F1', b: 'F2', i: 'F3', bi: 'F4', c: 'F5', ci: 'F6' };
// syntax colours, same palette as the notebook's code blocks
const NPDF_TOK = [[/hljs-(keyword|built_in|selector-tag|literal)/, '#8250DF'], [/hljs-(string|regexp|addition)/, '#0A6640'], [/hljs-(comment|quote|meta)/, '#6E7781', true], [/hljs-(number|variable|attr|params)/, '#0550AE'], [/hljs-(title|function|section|type)/, '#953800']];
function nCodeSegs(code, lang) {
  const div = document.createElement('div'); div.innerHTML = codeHtml(code, lang); const out = [];
  const walk = (node, col, it) => { for (const n of node.childNodes) { if (n.nodeType === 3) out.push({ t: n.nodeValue, c: col, i: it }); else if (n.nodeType === 1) { let c2 = col, i2 = it; const cls = n.className || ''; for (const [re, c, ital] of NPDF_TOK) if (re.test(cls)) { c2 = c; if (ital) i2 = true; break; } walk(n, c2, i2); } } };
  walk(div, '#24292F', false); return out;
}
function nMeasure(t, f, size) {
  const cv = nMeasure.c || (nMeasure.c = document.createElement('canvas').getContext('2d'));
  const fam = f === 'c' ? '"Courier New", "Liberation Mono", Courier, monospace' : '"Times New Roman", "Liberation Serif", Times, serif';
  cv.font = (f === 'b' ? 'bold ' : f === 'i' ? 'italic ' : f === 'bi' ? 'italic bold ' : '') + '100px ' + fam;
  return cv.measureText(t).width * size / 100;
}
// inline AST → items: words (real text), spaces, math / unusual characters (images)
let NPDF_NOHL = false; // hand-in PDF: highlights are drawn as plain text
function nInline(nodes, st, out, reg) {
  const word = (t, s2) => { const prev = out[out.length - 1]; if (prev && prev.k === 'm' && /^[A-Za-z0-9(\[“‘]/.test(t)) out.push({ k: 's', st: s2 }); if (winAnsi(t) == null) out.push(reg({ k: 'h', text: t, size: s2.size, color: s2.color, b: !!s2.b, i: !!s2.i }, s2)); else { const f = nFontKey(s2); out.push({ k: 'w', t, st: s2, f, w: nMeasure(t, f, s2.size) }); } };
  const words = (txt, s2) => { for (const part of String(txt).split(/(\s+)/)) { if (!part) continue; if (/^\s+$/.test(part)) out.push({ k: 's', st: s2 }); else word(part, s2); } };
  for (let k = 0; k < (nodes || []).length; k++) {
    const n = nodes[k]; if (!n) continue; const nx = nodes[k + 1];
    if ((n.t === 'sub' || n.t === 'sup') && nx && (nx.t === 'sub' || nx.t === 'sup') && nx.t !== n.t) { const sb = n.t === 'sub' ? n : nx, sp = n.t === 'sup' ? n : nx; out.push(reg({ k: 'm', tex: '{}_{' + C.scriptTex(sb.v) + '}^{' + C.scriptTex(sp.v) + '}', size: Math.round(st.size * 0.9 * 10) / 10, color: st.color }, st)); k++; continue; }
    if (n.t === 'sub' || n.t === 'sup') { out.push(reg({ k: 'm', tex: '{}' + (n.t === 'sub' ? '_' : '^') + '{' + C.scriptTex(n.v) + '}', size: Math.round(st.size * 0.9 * 10) / 10, color: st.color }, st)); continue; }
    if (n.t === 'text') words(n.v, st);
    else if (n.t === 'math' || n.t === 'dmath') out.push(reg({ k: n.t === 'dmath' ? 'dm' : 'm', tex: n.v, size: n.t === 'dmath' ? st.size : Math.round(st.size * 0.9 * 10) / 10, color: st.color }, st));
    else if (n.t === 'b') nInline(n.v, Object.assign({}, st, { b: true }), out, reg);
    else if (n.t === 'i') nInline(n.v, Object.assign({}, st, { i: true }), out, reg);
    else if (n.t === 'u') nInline(n.v, Object.assign({}, st, { u: true }), out, reg);
    else if (n.t === 'hl') nInline(n.v, NPDF_NOHL ? st : Object.assign({}, st, { hl: NPDF_HL[n.c] || NPDF_HL.yellow }), out, reg);
    else if (n.t === 'cfx') nInline(n.v, st, out, reg); // correction marker: just the corrected text
    else if (n.t === 'sty') nInline(n.v, Object.assign({}, st, n.c && STY_HEX[n.c] ? { color: STY_HEX[n.c] } : {}, n.s && STY_SZ[n.s] ? { size: Math.round(st.size * STY_SZ[n.s] * 10) / 10 } : {}), out, reg);
    else if (n.t === 'ask') { word('[?]', Object.assign({}, st, { color: '#B85F00', b: true })); out.push({ k: 's', st }); nInline(n.v, Object.assign({}, st, { color: '#B85F00', u: true }), out, reg); }
    else if (n.t === 'code') words(n.v, Object.assign({}, st, { code: true }));
    else if (n.t === 'ref') words((state.nums[n.id] || {}).label || '??', Object.assign({}, st, { color: '#2F5D8A', link: n.id })); // clickable in the PDF
    else if (Array.isArray(n.v)) nInline(n.v, st, out, reg);
    else if (typeof n.v === 'string') words(n.v, st);
  }
  return out;
}
// note text (paragraphs / lists, as the app stores it) → [{kind:'p'|'li', items, label?}]
function nParas(src, st, reg) {
  const out = [];
  for (const blk of C.parseNote(src || '')) {
    if (blk.type === 'p') { const items = []; blk.lines.forEach((ln, i) => { if (i) items.push({ k: 'br' }); nInline(ln, st, items, reg); }); out.push({ kind: 'p', items }); }
    else if (blk.type === 'list') { const cnt = []; blk.items.forEach((it, i) => { const L = (blk.levels && blk.levels[i]) || 0, ord = blk.kinds ? blk.kinds[i] : blk.ordered; cnt.length = L + 1; cnt[L] = (cnt[L] || (L === 0 ? (blk.start || 1) - 1 : 0)) + 1; out.push({ kind: 'li', lvl: L, label: blk.checks && blk.checks[i] >= 0 ? (blk.checks[i] ? '[x]' : '[  ]') : ord ? cnt[L] + '.' : ['•', '–', '·'][L % 3], items: nInline(it, st, [], reg) }); }); }
  }
  return out;
}
// one offscreen pass: measure every math / special item, rasterise them in a few sheets, keep only compact coverage masks
async function nRasterAll(R, onProg) {
  const ents = [...R.values()]; if (!ents.length) return;
  const css = await pdfKatexCss(); const S = 4;
  const fix = '.npm .katex-display{margin:0!important;text-align:left!important}.npm .katex-display>.katex{text-align:left!important}.npm{display:block;width:max-content;line-height:1;margin:0 0 10px 4px;white-space:nowrap}';
  const st = document.createElement('style'); st.textContent = fix; document.head.appendChild(st);
  const host = document.createElement('div'); host.style.cssText = 'position:fixed;left:-99999px;top:0;width:1600px;background:transparent;font-family:"Source Serif 4",Georgia,serif'; document.body.appendChild(host);
  const htmlOf = e => e.k === 'c' ? '<span style="font-family:\'Courier New\',\'Liberation Mono\',Courier,monospace;white-space:pre">' + esc(e.text) + '</span>' : e.k === 'h' ? '<span style="font-family:Georgia,\'Times New Roman\',serif;' + (e.b ? 'font-weight:bold;' : '') + (e.i ? 'font-style:italic;' : '') + '">' + esc(e.text) + '</span>' : km(e.tex, e.k === 'dm');
  try {
    for (let g = 0; g < ents.length; g += 40) {
      if (onProg) onProg(g, ents.length);
      const group = ents.slice(g, g + 40);
      host.innerHTML = group.map(e => '<div class="npm" style="font-size:' + e.size + 'px;color:' + (e.color || NPDF_INK) + '"><span class="nbl" style="display:inline-block;width:0;height:0"></span>' + htmlOf(e) + '</div>').join('');
      const hr = host.getBoundingClientRect(); const HW = Math.ceil(Math.max(...[...host.children].map(c => c.getBoundingClientRect().right - hr.left)) + 8); const HH = Math.ceil(host.scrollHeight + 4);
      group.forEach((e, i) => { const el = host.children[i]; const r = el.getBoundingClientRect(), mk = el.querySelector('.nbl').getBoundingClientRect(); e.x = r.left - hr.left; e.y = r.top - hr.top; e.w = r.width; e.h = r.height; e.base = Math.min(e.h, Math.max(0, mk.top - r.top)); });
      // pin every item where it was measured, so tiny layout differences in the image can't shift the others
      group.forEach((e, i) => { const el = host.children[i]; el.style.position = 'absolute'; el.style.left = e.x + 'px'; el.style.top = e.y + 'px'; el.style.margin = '0'; });
      const cl = host.cloneNode(true); cl.style.height = HH + 'px'; cl.style.position = 'relative'; cl.style.left = '0'; cl.style.top = '0'; const inner = new XMLSerializer().serializeToString(cl);
      const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + (HW * S) + '" height="' + (HH * S) + '"><foreignObject width="' + (HW * S) + '" height="' + (HH * S) + '"><div xmlns="http://www.w3.org/1999/xhtml" style="transform:scale(' + S + ');transform-origin:0 0;width:' + HW + 'px"><style>' + css + fix + '</style>' + inner + '</div></foreignObject></svg>';
      let d = null, CW = HW * S;
      try { const img = new Image(); await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); }); const c = document.createElement('canvas'); c.width = HW * S; c.height = HH * S; const x = c.getContext('2d'); x.drawImage(img, 0, 0); d = x.getImageData(0, 0, c.width, c.height).data; c.width = c.height = 0; } catch (er) { d = null; console.warn('math sheet failed', er && (er.message || er.type || er)); }
      if (!d) continue;
      for (const e of group) e.mask = nMask(d, CW, Math.floor(e.x * S), Math.floor(e.y * S), Math.ceil(e.w * S) + 2, Math.ceil(e.h * S) + 2, S);
    }
  } finally { host.remove(); st.remove(); }
}
// a comment's quoted words, at most n characters, never ending inside a formula
function cutQuote(q, n) { q = String(q || '').replace(/\$\$/g, '$').replace(/\s+/g, ' ').trim(); let t = n && q.length > n ? q.slice(0, n) : q, cut = t !== q; if ((t.match(/(?<!\\)\$/g) || []).length % 2) { t = t.slice(0, t.lastIndexOf('$')); cut = true; } if (t.split('==').length % 2 === 0) { const i = t.lastIndexOf('=='); t = t.slice(0, i) + t.slice(i + 2); } return t.trim() + (cut && !/…$/.test(t.trim()) ? '…' : ''); }
function nMask(d, CW, rx, ry, rw, rh, S) {
  const CH = d.length / 4 / CW; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = Math.max(0, ry); y < Math.min(CH, ry + rh); y++) for (let x = Math.max(0, rx); x < Math.min(CW, rx + rw); x++) if (d[(y * CW + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(CW - 1, x1 + 1); y1 = Math.min(CH - 1, y1 + 1);
  const pw = x1 - x0 + 1, ph = y1 - y0 + 1, rowB = Math.ceil(pw / 2); const out = new Uint8Array(ph * (rowB + 1));
  for (let y = 0; y < ph; y++) { const o = y * (rowB + 1); out[o] = 2; for (let x = 0; x < pw; x++) { const a = d[((y + y0) * CW + x + x0) * 4 + 3] >> 4; if (x & 1) out[o + 1 + (x >> 1)] |= a; else out[o + 1 + (x >> 1)] = a << 4; } }
  for (let y = ph - 1; y > 0; y--) { const o = y * (rowB + 1), p0 = (y - 1) * (rowB + 1); for (let b = 1; b <= rowB; b++) out[o + b] = (out[o + b] - out[p0 + b]) & 255; }
  return { al: out, pw, ph, ox: (x0 - rx) / S, oy: (y0 - ry) / S, mw: pw / S, mh: ph / S };
}
async function nMaskRef(pdf, e) {
  if (e.ref || !e.mask) return e.ref;
  const m = e.mask; const sm = await pdf.addStream('<< /Type /XObject /Subtype /Image /Width ' + m.pw + ' /Height ' + m.ph + ' /ColorSpace /DeviceGray /BitsPerComponent 4 /DecodeParms << /Predictor 12 /Colors 1 /BitsPerComponent 4 /Columns ' + m.pw + ' >> >>', m.al);
  e.ref = pdf.add('<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask ' + sm + ' 0 R >>', new Uint8Array(hexRgb(e.color || NPDF_INK)));
  return e.ref;
}
async function exportNotesPdf(o) {
  const m0 = state.docs.get(state.docId) || {}; computeNums();
  const W0 = o.size === 'fit' ? 612 : PDF_SIZES[o.size][1], H0 = o.size === 'fit' ? 792 : PDF_SIZES[o.size][2]; const W = o.ori === 'landscape' ? Math.max(W0, H0) : Math.min(W0, H0), H = o.ori === 'landscape' ? Math.min(W0, H0) : Math.max(W0, H0);
  const mar = o.mar || 54, CWd = W - 2 * mar; const BODY = 11;
  const R = new Map(); const reg = (it) => { const key = it.k + '|' + (it.tex || it.text) + '|' + it.size + '|' + (it.color || '') + '|' + (it.b ? 1 : 0) + (it.i ? 1 : 0); let e = R.get(key); if (!e) { e = Object.assign({ key }, it); R.set(key, e); } return { k: it.k, e }; };
  const base = { size: BODY, color: NPDF_INK };
  const minH = Math.min(4, ...ordered().filter(b => /^h[123]$/.test(b.type)).map(b => +b.type[1]));
  // pass 1: turn every block into items (collects all math)
  const plan = []; let cmtNo = 0; NPDF_NOHL = !!o.handin; o.skipped = 0;
  for (const b of ordered().map(frozen)) {
    if (b.aside && !o.asides) continue;
    if (b.type === 'page') continue;
    if (o.handin && b.type === 'box' && b.kind === 'sol' && !String(b.text || '').replace(/[\s\u200b]/g, '')) { o.skipped++; continue; } // hand-in: an empty solution box isn't handed in
    if (o.view && o.view !== 'all' && typeof viewHidden === 'function' && viewHidden(b)) continue; // export what the current view shows
    const P = { b };
    if (/^h[123]$/.test(b.type)) { const lv = +b.type[1] - minH; const sz = [16.5, 13.5, 12][Math.max(0, Math.min(2, lv))]; const st = Object.assign({}, base, { size: sz, b: true }); const n = (state.nums[b.id] || {}).num; P.items = nInline(n ? [{ t: 'text', v: n + '  ' }] : [], st, [], reg).concat(nInline(C.parseInline(b.text || ''), st, [], reg)); P.size = sz; }
    else if (b.type === 'p') P.paras = nParas(b.text, base, reg);
    else if (b.type === 'math') { P.eq = reg({ k: 'dm', tex: mathBlockTex(b.text || ''), size: BODY + 1, color: NPDF_INK }, base); P.num = (state.nums[b.id] || {}).label; }
    else if (b.type === 'box') {
      const K = KINDS[b.kind] || KINDS.rmk; const col = NPDF_COL[b.kind] || '#6B7682'; const n = state.nums[b.id] || {};
      P.col = col; P.heavy = NPDF_HEAVY.has(b.kind); P.kind = b.kind;
      const titleNodes = b.title ? C.parseInline(b.kind === 'proof' ? b.title.replace(/^\s*/, '') : b.title) : [];
      if (P.heavy) { const hs = Object.assign({}, base, { size: 10.5, b: true, color: '#FFFFFF' }); P.head = nInline([{ t: 'text', v: (K.num ? n.label || K.label : K.label) + (b.title ? '  ' : '') }], hs, [], reg).concat(nInline(titleNodes, Object.assign({}, hs, { b: false }), [], reg)); }
      else { const hs = Object.assign({}, base, b.kind === 'proof' || b.kind === 'sol' ? { i: true, b: b.kind === 'sol', color: b.kind === 'sol' ? col : NPDF_INK } : { b: true, color: col }); const lab = b.kind === 'proof' ? 'Proof' + (b.title ? ' ' : '') : (K.num ? n.label || K.label : K.label) + (b.title ? ' (' : ''); P.lead = nInline([{ t: 'text', v: lab }], hs, [], reg).concat(nInline(titleNodes, hs, [], reg)).concat(nInline([{ t: 'text', v: (b.title && b.kind !== 'proof' ? ')' : '') + '.' }], hs, [], reg)); }
      P.paras = nParas(b.text, base, reg);
      if (b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.note) P.answer = nParas(b.marks.ask.note, base, reg);
    }
    else if (b.type === 'table') { const rows = rowsOf(b); if (rows.some(r => r.some(c => c))) P.rows = rows.map((r, i) => r.map(c => nInline(C.parseInline(c || ''), Object.assign({}, base, { size: 10, b: i === 0 }), [], reg))); else continue; }
    else if (b.type === 'code') { // coloured pieces → lines (long ones wrapped by character count, Courier is monospaced); a run of characters Courier lacks (box drawing) is a picture
      const cwid = nMeasure('M', 'c', 9), maxc = Math.max(10, Math.floor((CWd - 14) / cwid)), vl = P.code = [[]]; let col = 0;
      for (const sg of nCodeSegs(String(b.text || '').replace(/\t/g, '    '), b.lang)) sg.t.split('\n').forEach((pt, k) => { if (k) { vl.push([]); col = 0; }
        for (const run of pt.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) || []) { let L = [...run]; while (L.length) { if (col >= maxc) { vl.push([]); col = 0; } const t = L.splice(0, maxc - col), tx = t.join(''); vl[vl.length - 1].push({ t: tx, c: sg.c, i: sg.i, col, w: t.length * cwid, e: winAnsi(tx) == null ? reg({ k: 'c', text: tx, size: 9, color: sg.c }).e : null }); col += t.length; } } });
      while (vl.length > 1 && !vl[vl.length - 1].length) vl.pop(); }
    else if (b.type === 'image') { if (!(b.img && (b.img.asset || b.img.data))) continue; try { const blob = await (await fetch(imgSrc(b.img))).blob(), bmp = await createImageBitmap(blob); P.pic = { blob, bmp, h: Math.min(H - 2 * mar - 40, CWd * Math.min(1, (b.img.w || 100) / 100) * bmp.height / bmp.width) }; } catch (er) { continue; } P.cap = nInline(C.parseInline(b.img.cap || ''), Object.assign({}, base, { size: 9.5 }), [], reg); P.figLabel = (state.nums[b.id] || {}).label; }
    else if (b.type === 'ink') { if (!Ink.has(b.ink)) continue; P.cap = nInline(C.parseInline(b.ink.cap || ''), Object.assign({}, base, { size: 9.5 }), [], reg); P.figLabel = (state.nums[b.id] || {}).label; }
    else if (b.type === 'divider') P.rule = true;
    else continue;
    if (o.comments) {
      const CS = Object.assign({}, base, { size: 9.5 }); const list = (b.comments || []).filter(c => !c.resolved && ((c.text || '').trim() || (c.replies || []).length));
      if (list.length) P.cmts = list.map(c => { const num = ++cmtNo; return { num, who: c.who, region: c.region || null, head: nInline([{ t: 'text', v: 'Comment ' + num + ' · ' + (c.who === 'claude' ? 'Claude' : 'My note') + (c.region ? ' (on the marked area)' : '') }], Object.assign({}, CS, { b: true, color: '#7A3E9D' }), [], reg), quote: c.quote && !c.region ? nInline(C.parseInline('“' + cutQuote(c.quote, 180) + '”'), Object.assign({}, CS, { i: true, color: '#5C6773' }), [], reg) : null, paras: nParas(c.text || '', CS, reg), replies: (c.replies || []).filter(r => (r.text || '').trim()).map(r => ({ lead: nInline([{ t: 'text', v: (r.who === 'claude' ? 'Claude:' : 'Me:') }], Object.assign({}, CS, { b: true, color: r.who === 'claude' ? '#7A3E9D' : NPDF_INK }), [], reg), paras: nParas(r.text, CS, reg) })) }; });
    }
    plan.push(P);
  }
  const titleItems = nInline(C.parseInline(m0.title || 'Notes'), Object.assign({}, base, { size: 20, b: true }), [], reg);
  if (o.onProg) o.onProg('Typesetting math…');
  await nRasterAll(R);
  const pdf = new PdfW(); const catalog = pdf.ref(), pagesRef = pdf.ref();
  const fonts = { F1: 'Times-Roman', F2: 'Times-Bold', F3: 'Times-Italic', F4: 'Times-BoldItalic', F5: 'Courier', F6: 'Courier-Oblique' }; const fontRefs = {};
  for (const [k, v] of Object.entries(fonts)) fontRefs[k] = pdf.add('<< /Type /Font /Subtype /Type1 /BaseFont /' + v + ' /Encoding /WinAnsiEncoding >>');
  const GH1 = pdf.add('<< /Type /ExtGState /CA 0.55 /ca 0.55 /BM /Multiply >>'), GH2 = pdf.add('<< /Type /ExtGState /CA 0.32 /ca 0.32 /BM /Multiply >>'), GN = pdf.add('<< /Type /ExtGState /CA 1 /ca 1 /BM /Normal >>');
  for (const e of R.values()) await nMaskRef(pdf, e);
  // ---- layout
  const pages = []; let cur = null, y = 0, box = null; const docCache = {};
  const Y = (v) => PF(H - v);
  const op = (s) => cur.ops.push(s);
  const closeSeg = () => { if (!box) return; const y1 = y + (box.padB || 0); const x0 = box.x0, w = box.w; let g = ''; if (box.bg) g += (box.bgCol ? pdfRgb(box.bgCol) : pdfRgb(box.col, box.bgA)) + ' rg ' + PF(x0) + ' ' + Y(y1) + ' ' + PF(w) + ' ' + PF(y1 - box.y0) + ' re f '; if (box.frame) g += pdfRgb(box.col, 0.55) + ' RG 0.7 w ' + (box.dashFrame ? '[3 2] 0 d ' : '') + PF(x0) + ' ' + Y(y1) + ' ' + PF(w) + ' ' + PF(y1 - box.y0) + ' re S ' + (box.dashFrame ? '[] 0 d ' : ''); if (box.bar) g += pdfRgb(box.col, box.barA || 1) + ' RG ' + PF(box.bar) + ' w ' + (box.dash ? '[3 2] 0 d ' : '') + PF(x0 + box.bar / 2) + ' ' + Y(box.y0) + ' m ' + PF(x0 + box.bar / 2) + ' ' + Y(y1) + ' l S ' + (box.dash ? '[] 0 d ' : ''); cur.ops.splice(box.at, 0, g); };
  const newPage = () => { if (box) closeSeg(); cur = { ops: [], x: {}, n: 0, inkRes: null }; pages.push(cur); y = mar; if (box) { box.y0 = y; box.at = 0; } };
  const room = () => H - mar - 12 - y;
  const need = (h) => { if (h > room() && y > mar + 2) newPage(); };
  const useImg = (ref) => { const nm = 'M' + (cur.n++); cur.x[nm] = ref; return nm; };
  const fillRect = (x, yy, w, h, col, a) => op(pdfRgb(col, a) + ' rg ' + PF(x) + ' ' + Y(yy + h) + ' ' + PF(w) + ' ' + PF(h) + ' re f');
  const itemW = (it) => it.k === 'w' ? it.w : it.k === 's' ? nMeasure(' ', nFontKey(it.st), it.st.size) : it.e && it.e.mask ? it.e.w : it.e ? (it.e.w || 0) : 0;
  const itemText = (it) => it.k === 'w' ? it.t : it.e ? (it.e.tex != null ? '$' + it.e.tex + '$' : it.e.text) : '';
  // break items into lines and draw them
  const flow = (items, x0, width, opt) => {
    opt = opt || {}; const size = opt.size || BODY; const lines = []; let line = [], lw = 0, pend = null;
    const push = () => { lines.push(line); line = []; lw = 0; pend = null; };
    const chunks = []; let ch = null;
    for (const it of items) {
      if (it.k === 'br' || it.k === 'dm') { if (ch) chunks.push(ch); ch = null; chunks.push({ ctl: it }); continue; }
      if (it.k === 's') { if (ch) chunks.push(ch); ch = null; chunks.push({ sp: it }); continue; }
      if (!ch) ch = { items: [], w: 0 }; ch.items.push(it); ch.w += itemW(it);
    }
    if (ch) chunks.push(ch);
    for (const c of chunks) {
      if (c.ctl) { if (c.ctl.k === 'br') push(); else { if (line.length) push(); lines.push({ display: c.ctl }); } continue; }
      if (c.sp) { if (line.length) pend = c.sp; continue; }
      const sw = pend ? itemW(pend) : 0;
      if (line.length && lw + sw + c.w > width + 0.01) push();
      else if (pend) { line.push(pend); lw += sw; }
      pend = null; for (const it of c.items) line.push(it); lw += c.w;
    }
    if (line.length || !lines.length) lines.push(line);
    let lastBase = null, lastRight = x0;
    for (const ln of lines) {
      if (ln.display) { const e = ln.display.e; const sc = e.w > width ? width / e.w : 1; const h = (e.h || size) * sc + 8; need(h); if (e.mask) { const nm = useImg(e.ref); const ix = x0 + Math.max(0, (width - e.w * sc) / 2) + e.mask.ox * sc, iy = y + 4 + e.mask.oy * sc; op('q ' + PF(e.mask.mw * sc) + ' 0 0 ' + PF(e.mask.mh * sc) + ' ' + PF(ix) + ' ' + Y(iy + e.mask.mh * sc) + ' cm /' + nm + ' Do Q'); op('q BT 3 Tr /F1 6 Tf 1 0 0 1 ' + PF(x0) + ' ' + Y(y + h / 2) + ' Tm (' + winAnsiLossy(itemText(ln.display).slice(0, 400)) + ') Tj ET Q'); } y += h; lastBase = y - 4; lastRight = x0 + width; continue; }
      let asc = size * 0.78, desc = size * 0.24;
      for (const it of ln) { const s = it.st ? it.st.size : size; if (it.k === 'w') { asc = Math.max(asc, s * 0.78); desc = Math.max(desc, s * 0.24); } else if (it.e) { asc = Math.max(asc, it.e.base || s * 0.78); desc = Math.max(desc, (it.e.h || s) - (it.e.base || s * 0.78)); } }
      const lh = Math.max(size * (opt.lh || 1.32), asc + desc + size * 0.28); need(lh);
      const base = y + (lh - asc - desc) / 2 + asc; const lineW = ln.reduce((a, it) => a + itemW(it), 0);
      let x = opt.align === 'center' ? x0 + Math.max(0, (width - lineW) / 2) : x0;
      // highlights first
      { let xx = x; ln.forEach((it, i) => { const w = itemW(it); const hl = it.st && (it.st.hl || (it.st.code && it.k === 'w' ? '#EEF1F4' : null)); if (hl) { const nx = ln[i + 1]; const ext = nx && nx.st && nx.st.hl ? 0 : 0; fillRect(xx - 0.5, base - size * 0.82, w + 1 + ext, size * 1.1, hl); } xx += w; }); }
      let txt = '';
      for (const it of ln) {
        const w = itemW(it);
        if (it.k === 'w' && it.st.link) { const s = it.st; const ls = cur.links = cur.links || []; const lp = ls[ls.length - 1]; if (lp && lp.id === s.link && Math.abs(lp.top - (base - s.size * 0.86)) < 0.5 && x - lp.x1 < s.size) lp.x1 = x + w + 0.5; else ls.push({ id: s.link, x0: x - 0.5, x1: x + w + 0.5, top: base - s.size * 0.86, bot: base + s.size * 0.26 }); }
        if (it.k === 'w') { const s = it.st; txt += 'BT 0 Tr ' + pdfRgb(s.color || NPDF_INK) + ' rg /' + NFONT_PDF[it.f] + ' ' + PF(s.size) + ' Tf 1 0 0 1 ' + PF(x) + ' ' + Y(base) + ' Tm (' + winAnsi(it.t) + ') Tj ET\n'; if (s.u) txt += pdfRgb(s.color || NPDF_INK) + ' RG 0.5 w ' + PF(x) + ' ' + Y(base + 1.6) + ' m ' + PF(x + w) + ' ' + Y(base + 1.6) + ' l S\n'; }
        else if (it.k === 's') { if (it.st && it.st.u) txt += pdfRgb(it.st.color || NPDF_INK) + ' RG 0.5 w ' + PF(x) + ' ' + Y(base + 1.6) + ' m ' + PF(x + w) + ' ' + Y(base + 1.6) + ' l S\n'; }
        else if (it.e && it.e.mask) { const e = it.e; const nm = useImg(e.ref); const top = base - (e.base || 0); txt += 'q ' + PF(e.mask.mw) + ' 0 0 ' + PF(e.mask.mh) + ' ' + PF(x + e.mask.ox) + ' ' + Y(top + e.mask.oy + e.mask.mh) + ' cm /' + nm + ' Do Q\n'; txt += 'q BT 3 Tr /F1 ' + PF(Math.max(4, Math.min(size, w / Math.max(1, itemText(it).length) * 1.9))) + ' Tf 1 0 0 1 ' + PF(x) + ' ' + Y(base) + ' Tm (' + winAnsiLossy(itemText(it)) + ') Tj ET Q\n'; }
        else if (it.e) { txt += 'BT 0 Tr ' + pdfRgb(it.e.color || NPDF_INK) + ' rg /F1 ' + PF(size) + ' Tf 1 0 0 1 ' + PF(x) + ' ' + Y(base) + ' Tm (' + winAnsiLossy(itemText(it)) + ') Tj ET\n'; }
        x += w;
      }
      op(txt); y += lh; lastBase = base; lastRight = x;
    }
    return { lastBase, lastRight };
  };
  // the height of the first line of some items (a big formula counts whole); with the formula under it when the line only introduces one (intro)
  const firstH = (items, width, size, intro) => {
    size = size || BODY; let asc = size * 0.78, desc = size * 0.24, w = 0, n = 0;
    for (const it of items) { if (it.k === 'dm') { const e = it.e, h = (e.h || size) * Math.min(1, width / (e.w || 1)) + 8; return n > (intro || 0) ? Math.max(size * 1.32, asc + desc + size * 0.28) : (n ? size * 1.6 : 0) + h; } if (it.k === 'br') break; if (it.k === 's') continue;
      w += itemW(it); if (n && w > width) break; n++; if (it.e) { asc = Math.max(asc, it.e.base || 0); desc = Math.max(desc, (it.e.h || 0) - (it.e.base || 0)); } }
    return Math.max(size * 1.32, asc + desc + size * 0.28);
  };
  // the least a block needs at the bottom of a page: its title with the first line, formula or picture under it. A heading takes the block after it along
  const startH = (i) => {
    const P = plan[i]; if (!P) return 0; const L = P.paras && P.paras[0];
    if (P.items) return P.size * 1.25 + 14 + startH(i + 1); if (P.eq) return (P.eq.e.h || 20) + 12;
    if (P.heavy) return 30 + (L ? firstH(L.items, CWd - 16) : 0); if (P.col) return 12 + firstH(P.lead.concat(L ? L.items : []), CWd - 18, BODY, P.lead.length);
    if (L) return firstH(L.items, CWd); if (P.rows) return 44; if (P.code) return 20 + Math.min(3, P.code.length) * 12.5; if (P.pic) return P.pic.h + 26;
    if (P.b.type === 'ink') { const k = Ink.data(P.b); return Math.min(H - 2 * mar - 40, CWd * 0.92 * (k.h || 420) / (k.w || 1000)) + 26; } return 8;
  };
  const paras = (list, x0, width, lead, fsz) => {
    let r = null; const FS = fsz || BODY;
    list.forEach((p, i) => {
      const items = i === 0 && lead ? lead.concat([{ k: 's', st: Object.assign({}, base, { size: FS }) }], p.items) : p.items;
      if (p.kind === 'li') { const ind = (p.lvl || 0) * 16; const lw = nMeasure(p.label + ' ', 'r', FS); need(firstH(items, width - ind - Math.max(16, lw + 6), FS)); op('BT 0 Tr ' + pdfRgb(NPDF_INK) + ' rg /F1 ' + FS + ' Tf 1 0 0 1 ' + PF(x0 + 4 + ind) + ' ' + Y(y + FS * 1.05) + ' Tm (' + winAnsiLossy(p.label) + ') Tj ET'); r = flow(items, x0 + ind + Math.max(16, lw + 6), width - ind - Math.max(16, lw + 6), { size: FS }); y += 1.5; }
      else { r = flow(items, x0, width, { size: FS }); y += FS * 0.45; }
    });
    if (!list.length && lead) { r = flow(lead, x0, width, { size: FS }); y += FS * 0.45; }
    return r;
  };
  newPage();
  // title
  flow(titleItems, mar, CWd, { size: 20, lh: 1.2 }); y += 2;
  { const VN = { main: 'Main view (no asides)', results: 'Results only', marked: 'Marked blocks' }; const sub = [m0.course, VN[o.view], new Date(m0.updated || Date.now()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })].filter(Boolean).join('  ·  '); op('BT 0 Tr ' + pdfRgb('#5C6773') + ' rg /F1 10 Tf 1 0 0 1 ' + PF(mar) + ' ' + Y(y + 10) + ' Tm (' + winAnsiLossy(sub) + ') Tj ET'); y += 18; op(pdfRgb('#D9DEE4') + ' RG 0.6 w ' + PF(mar) + ' ' + Y(y) + ' m ' + PF(W - mar) + ' ' + Y(y) + ' l S'); y += 12; }
  const anchors = {};
  for (const [pi, P] of plan.entries()) {
    const b = P.b;
    if (cur && !anchors[b.id]) anchors[b.id] = { page: cur, y };
    if (b.aside) { box = { col: '#7A3E9D', x0: mar - 8, w: CWd + 16, bar: 2, dash: true, bg: false, y0: y, at: cur.ops.length, padB: 0 }; }
    if (P.items) { y += P.size > 14 ? 10 : 7; need(startH(pi)); flow(P.items, mar, CWd, { size: P.size, lh: 1.25 }); if (P.size > 14) { op(pdfRgb('#E8ECF0') + ' RG 0.5 w ' + PF(mar) + ' ' + Y(y + 1) + ' m ' + PF(W - mar) + ' ' + Y(y + 1) + ' l S'); y += 4; } y += 3; }
    else if (P.eq) { const e = P.eq.e; need((e.h || 20) + 12); const y0 = y; flow([P.eq], mar, CWd); if (P.num) op('BT 0 Tr ' + pdfRgb(NPDF_INK) + ' rg /F1 ' + BODY + ' Tf 1 0 0 1 ' + PF(W - mar - nMeasure(P.num, 'r', BODY)) + ' ' + Y((y0 + y) / 2 + BODY * 0.35) + ' Tm (' + winAnsiLossy(P.num) + ') Tj ET'); y += 4; }
    else if (P.col) {
      y += 6; const heavy = P.heavy;
      if (heavy) {
        need(startH(pi)); const hh = 17; const yb = y; box = { col: P.col, x0: mar, w: CWd, bg: true, bgA: 0.05, frame: true, y0: yb, at: cur.ops.length, padB: 6 };
        fillRect(mar, y, CWd, hh, P.col); const sy = y; y += 1; flow(P.head, mar + 7, CWd - 14, { size: 10.5, lh: 1.25 }); y = Math.max(y, sy + hh) + 5;
        const r = paras(P.paras, mar + 8, CWd - 16, null); y += 1; closeSeg(); box = null; y += 6;
      } else {
        need(startH(pi)); const proofish = P.kind === 'proof' || P.kind === 'sol';
        const framed = ['ex', 'warn', 'fix', 'pencil', 'claim'].includes(P.kind);
        box = framed ? { col: P.col, x0: mar, w: CWd, frame: true, dashFrame: P.kind === 'pencil', bg: P.kind !== 'claim', bgA: 0.05, y0: y, at: cur.ops.length, padB: 3 } : { col: P.col, x0: mar, w: CWd, bar: proofish ? 1.6 : 2.6, barA: proofish ? 0.55 : 1, bg: !proofish, bgA: 0.05, y0: y, at: cur.ops.length, padB: 3 };
        y += 3; const r = paras(P.paras, mar + 10, CWd - 18, P.lead);
        if (P.answer && P.answer.length) { y += 2; paras(P.answer, mar + 10, CWd - 18, nInline([{ t: 'text', v: 'Answer.' }], Object.assign({}, base, { b: true, color: '#2E7D32' }), [], reg)); }
        if (proofish && r && r.lastBase != null) { const qx = W - mar - 12; op(pdfRgb(NPDF_INK, 0.7) + ' RG 0.6 w ' + PF(qx) + ' ' + Y(r.lastBase) + ' 6 6 re S'); }
        closeSeg(); box = null; y += 5;
      }
    }
    else if (P.paras) paras(P.paras, mar, CWd, null);
    else if (P.rows) {
      y += 4; const nc = Math.max(...P.rows.map(r => r.length)); const cw = CWd / nc;
      for (let ri = 0; ri < P.rows.length; ri++) {
        // measure the row by laying it out off-page
        const saveY = y, saveOps = cur.ops.length, savePage = pages.length, saveN = cur.n; let rowH = 0;
        for (let ci = 0; ci < nc; ci++) { y = 0; const t0 = cur.ops.length; flow(P.rows[ri][ci] || [], 0, cw - 8, { size: 10 }); rowH = Math.max(rowH, y); cur.ops.length = t0; }
        cur.ops.length = saveOps; cur.n = saveN; y = saveY; rowH = Math.max(rowH, 14) + 4;
        need(rowH); const ry = y;
        if (ri === 0) fillRect(mar, ry, CWd, rowH, '#34495E', 0.08);
        for (let ci = 0; ci < nc; ci++) { y = ry + 2; flow(P.rows[ri][ci] || [], mar + ci * cw + 4, cw - 8, { size: 10 }); }
        y = ry + rowH;
        op(pdfRgb('#1B2430', ri === 0 ? 0.9 : 0.35) + ' RG ' + (ri === 0 ? '0.8' : '0.4') + ' w ' + PF(mar) + ' ' + Y(y) + ' m ' + PF(W - mar) + ' ' + Y(y) + ' l S' + (ri === 0 ? ' ' + PF(mar) + ' ' + Y(ry) + ' m ' + PF(W - mar) + ' ' + Y(ry) + ' l S' : ''));
      }
      y += 8;
    }
    else if (P.code != null) {
      const fs = 9, cwid = nMeasure('M', 'c', fs), vlines = P.code;
      need(12 + Math.min(3, vlines.length) * fs * 1.38); y += 3; box = { col: '#D0D7DE', x0: mar, w: CWd, bg: true, bgA: 1, frame: false, y0: y, at: cur.ops.length, padB: 4 }; box.bgCol = '#F6F8FA'; y += 5;
      if (b.lang) { op('BT 0 Tr ' + pdfRgb('#6E7781') + ' rg /F1 7.5 Tf 1 0 0 1 ' + PF(W - mar - 6 - nMeasure(b.lang, 'r', 7.5)) + ' ' + Y(y + 6) + ' Tm (' + winAnsiLossy(b.lang) + ') Tj ET'); }
      for (const ln of vlines) { need(fs * 1.38); let t = ''; for (const sg of ln) { if (sg.e && sg.e.mask) { const m = sg.e.mask, sx = sg.w / (sg.e.w || sg.w); t += 'q ' + PF(m.mw * sx) + ' 0 0 ' + PF(m.mh) + ' ' + PF(mar + 7 + sg.col * cwid + m.ox * sx) + ' ' + Y(y + fs - sg.e.base + m.oy + m.mh) + ' cm /' + useImg(sg.e.ref) + ' Do Q\n'; continue; } t += 'BT 0 Tr ' + pdfRgb(sg.c) + ' rg /' + (sg.i ? 'F6' : 'F5') + ' ' + fs + ' Tf 1 0 0 1 ' + PF(mar + 7 + sg.col * cwid) + ' ' + Y(y + fs) + ' Tm (' + winAnsiLossy(sg.t) + ') Tj ET\n'; } if (t) op(t); y += fs * 1.38; }
      closeSeg(); box = null; y += 10;
    }
    else if (b.type === 'image') {
      try {
        const { blob, bmp } = P.pic; let bytes = new Uint8Array(await blob.arrayBuffer());
        if (!(bytes[0] === 0xFF && bytes[1] === 0xD8)) { const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0); bytes = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88))).arrayBuffer()); }
        const ref = pdf.add('<< /Type /XObject /Subtype /Image /Width ' + bmp.width + ' /Height ' + bmp.height + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>', bytes);
        let w = CWd * Math.min(1, (b.img.w || 100) / 100), h = w * bmp.height / bmp.width; const maxH = H - 2 * mar - 40; if (h > maxH) { h = maxH; w = h * bmp.width / bmp.height; }
        y += 6; need(h + 20); const nm = useImg(ref); op('q ' + PF(w) + ' 0 0 ' + PF(h) + ' ' + PF(mar + (CWd - w) / 2) + ' ' + Y(y + h) + ' cm /' + nm + ' Do Q'); y += h + 4;
        const lab = nInline([{ t: 'text', v: (P.figLabel || 'Figure') + '. ' }], Object.assign({}, base, { size: 9.5, b: true }), [], reg); flow(lab.concat(P.cap), mar, CWd, { size: 9.5, align: 'center' }); y += 6;
      } catch (er) {}
    }
    else if (b.type === 'ink') {
      const ink = Ink.data(b); let w = CWd * 0.92, s = w / (ink.w || 1000), h = (ink.h || 420) * s; const maxH = H - 2 * mar - 40; if (h > maxH) { s = maxH / (ink.h || 420); h = maxH; w = (ink.w || 1000) * s; }
      y += 6; need(h + 20); if (!cur.inkRes) cur.inkRes = { n: 0, x: cur.x, cache: docCache };
      op(await inkPagePdf(pdf, ink, { x: mar + (CWd - w) / 2, yTop: H - y, s }, { bg: false }, cur.inkRes));
      if (P.cmts) for (const c of P.cmts) if (c.region) { const r = c.region, gx = mar + (CWd - w) / 2 + r.x * s, gy = y + r.y * s; op('q ' + pdfRgb('#7A3E9D') + ' RG 1 w [3 2] 0 d ' + PF(gx) + ' ' + Y(gy + r.h * s) + ' ' + PF(r.w * s) + ' ' + PF(r.h * s) + ' re S Q'); fillRect(gx, gy - 11, nMeasure(String(c.num), 'b', 8) + 6, 11, '#7A3E9D'); op('BT 0 Tr 1 1 1 rg /F2 8 Tf 1 0 0 1 ' + PF(gx + 3) + ' ' + Y(gy - 3) + ' Tm (' + c.num + ') Tj ET'); }
      y += h + 4;
      if (ink.img && !(ink.cap || '').trim()) { if (ink.src) { const t = String(ink.src); op('BT 0 Tr ' + pdfRgb('#9AA5B0') + ' rg /F1 8.5 Tf 1 0 0 1 ' + PF(mar + (CWd - nMeasure(t, 'r', 8.5)) / 2) + ' ' + Y(y + 8) + ' Tm (' + winAnsiLossy(t) + ') Tj ET'); y += 12; } y += 6; }
      else { const lab = nInline([{ t: 'text', v: (P.figLabel || 'Figure') + '. ' }], Object.assign({}, base, { size: 9.5, b: true }), [], reg); flow(lab.concat(P.cap), mar, CWd, { size: 9.5, align: 'center' }); y += 6; }
    }
    else if (P.rule) { y += 6; need(8); op(pdfRgb('#9AA5B0') + ' RG 0.5 w ' + PF(mar) + ' ' + Y(y) + ' m ' + PF(W - mar) + ' ' + Y(y) + ' l S'); y += 8; }
    if (b.aside && box) { closeSeg(); box = null; y += 4; }
    if (P.cmts) for (const c of P.cmts) {
      need(30); box = { col: '#7A3E9D', x0: mar + 14, w: CWd - 14, bar: 2, bg: true, bgA: 0.06, y0: y, at: cur.ops.length, padB: 2 }; y += 3;
      flow(c.head, mar + 22, CWd - 30, { size: 9.5, lh: 1.25 });
      if (c.quote) flow(c.quote, mar + 22, CWd - 30, { size: 9.5, lh: 1.25 });
      if (c.paras.length) paras(c.paras, mar + 22, CWd - 30, null, 9.5);
      for (const r of c.replies) paras(r.paras, mar + 30, CWd - 38, r.lead, 9.5);
      closeSeg(); box = null; y += 6;
    }
  }
  // page numbers + assemble
  const kids = []; const prefs = pages.map(() => pdf.ref());
  for (let i = 0; i < pages.length; i++) {
    const pg = pages[i]; const t = String(i + 1); pg.ops.push('BT 0 Tr ' + pdfRgb('#9AA5B0') + ' rg /F1 9 Tf 1 0 0 1 ' + PF(W / 2 - nMeasure(t, 'r', 9) / 2) + ' ' + PF(mar / 2) + ' Tm (' + t + ') Tj ET');
    const cs = await pdf.addStream('<< >>', '1 J 1 j\n' + pg.ops.join('\n'));
    // links: each reference ("Theorem 2", "(4)", "§3") jumps to that block, as in the app
    const annots = [];
    for (const L of pg.links || []) {
      const t = anchors[L.id]; const ti = t ? pages.indexOf(t.page) : -1; if (ti < 0) continue;
      annots.push(pdf.add('<< /Type /Annot /Subtype /Link /Rect [' + PF(L.x0) + ' ' + Y(L.bot) + ' ' + PF(L.x1) + ' ' + Y(L.top) + '] /Border [0 0 0] /H /I /Dest [' + prefs[ti] + ' 0 R /XYZ 0 ' + Y(Math.max(0, t.y - 8)) + ' null] >>'));
    }
    kids.push(pdf.set(prefs[i], '<< /Type /Page /Parent ' + pagesRef + ' 0 R /MediaBox [0 0 ' + PF(W) + ' ' + PF(H) + '] /Resources << /Font << ' + Object.entries(fontRefs).map(([k, v]) => '/' + k + ' ' + v + ' 0 R').join(' ') + ' >> /ExtGState << /GH1 ' + GH1 + ' 0 R /GH2 ' + GH2 + ' 0 R /GN ' + GN + ' 0 R >> /XObject << ' + Object.entries(pg.x).map(([k, v]) => '/' + k + ' ' + v + ' 0 R').join(' ') + ' >> >>' + (annots.length ? ' /Annots [' + annots.map(a => a + ' 0 R').join(' ') + ']' : '') + ' /Contents ' + cs + ' 0 R >>'));
  }
  pdf.set(pagesRef, '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>');
  pdf.set(catalog, '<< /Type /Catalog /Pages ' + pagesRef + ' 0 R >>');
  return pdf.blob(catalog);
}
function exportNotesPdfDialog(withCmts) {
  if (isInkDoc()) { if (withCmts) toast('Comments aren’t included in handwritten-page PDFs yet'); exportInkPdf(); return; }
  const m0 = state.docs.get(state.docId) || {};
  const last = (() => { try { return JSON.parse(lsGet('nb.npdfopts') || '{}'); } catch (e) { return {}; } })();
  const nm = ((m0.title || 'Notes').replace(/\//g, '-').replace(/[\\/:*?"<>|]+/g, '').trim() || 'notes');
  const sizes = Object.entries(PDF_SIZES).filter(([k]) => k !== 'fit');
  const m = modal('<div class="pdfx"><b>Save as PDF</b>' +
    '<div class="pxk">' + pxCheck('handin', 'To hand in', last.handin, 'No highlights, comments or asides; empty solution boxes are left out') + pxCheck('cmts', 'Comments', withCmts) + (['main', 'results', 'marked'].includes(state.view) ? '<span class="hint">Only the ' + { main: 'Main', results: 'Results', marked: 'Marked' }[state.view] + ' view</span>' : pxCheck('asides', 'Asides', last.asides !== false)) + '</div>' + pdfFoot(
    '<label class="pxr"><span>Page size</span><select data-p="size">' + sizes.map(([k, v]) => '<option value="' + k + '"' + ((last.size || 'letter') === k ? ' selected' : '') + '>' + v[0] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Margins</span><select data-p="mar">' + [['36', 'Narrow (½ in)'], ['54', 'Normal (¾ in)'], ['72', 'Wide (1 in)']].map(x => '<option value="' + x[0] + '"' + (String(last.mar || 54) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Orientation</span><select data-p="ori"><option value="portrait"' + (last.ori !== 'landscape' ? ' selected' : '') + '>Portrait</option><option value="landscape"' + (last.ori === 'landscape' ? ' selected' : '') + '>Landscape</option></select></label>', nm));
  const q = s => m.querySelector('[data-p="' + s + '"]');
  // to hand in: the comments / asides boxes are switched off (and greyed) while it is chosen
  const syncPreset = () => { const h = q('handin').checked; ['cmts', 'asides'].forEach(k => { const x = q(k); if (!x) return; if (h) { x.dataset.was = x.dataset.was || (x.checked ? '1' : '0'); x.checked = false; } else if (x.dataset.was) { x.checked = x.dataset.was === '1'; delete x.dataset.was; } x.disabled = h; }); };
  q('handin').addEventListener('change', syncPreset); syncPreset();
  q('go').addEventListener('click', async () => {
    const handin = q('handin').checked;
    const o = { comments: !handin && q('cmts').checked, size: q('size').value, mar: +q('mar').value, ori: q('ori').value, asides: handin ? false : q('asides') ? q('asides').checked : true }; lsSet('nb.npdfopts', JSON.stringify(Object.assign({}, o, handin ? { handin: true, asides: last.asides, comments: undefined } : {}))); o.view = state.view || 'all'; o.handin = handin;
    const go = q('go'); go.disabled = true; const st = m.querySelector('.pxst'); st.textContent = 'Laying out the pages…';
    try { if (state.editing) stopEdit(); const blob = await exportNotesPdf(Object.assign(o, { onProg: t => { st.textContent = t; } }, o)); const fn = (q('name').value.trim() || nm).replace(/\.pdf$/i, '') + (o.comments ? ' (with comments)' : '') + '.pdf';
      if (await saveFile(fn, blob)) { m.remove(); if (o.skipped) toast('Saved ' + fn + ' — ' + o.skipped + ' empty solution box' + (o.skipped > 1 ? 'es' : '') + ' left out'); } else { st.textContent = 'Not saved — try again.'; go.disabled = false; } } // the dialog stays open unless the PDF was saved
    catch (e) { console.error(e); st.textContent = 'Couldn’t make the PDF: ' + ((e && e.message) || e); go.disabled = false; }
  });
}
Object.assign(window.__nb || (window.__nb = {}), { exportNotesPdf, nRasterAll });

// ---------------------------------------------------------------- LaTeX export
const LBL = (id) => 'b:' + id;
function texCtx() { return { ref: (id) => { const t = state.blocks.get(id); const n = state.nums[id]; if (!t || !n) return '??'; if (t.type === 'math') return '\\eqref{' + LBL(id) + '}'; return '\\hyperref[' + LBL(id) + ']{' + C.noteToLatex(n.label, {}).replace(/\$|\\mbox\{\}/g, '').replace(/§/g, '\\S') + '}'; } }; }
function inl(src, ctx) { return C.noteToLatex(src || '', ctx).replace(/\\\\\n/g, ' ').replace(/^\\mbox\{\}$/, ''); }
const LST = { python: 'Python', r: 'R', c: 'C', cpp: 'C++', java: 'Java', sql: 'SQL', bash: 'bash', matlab: 'Matlab', julia: '', javascript: '', latex: 'TeX' };
function blockLatex(b, opt) {
  b = frozen(b);
  opt = opt || {};
  const ctx = Object.assign(texCtx(), { plain: !!opt.plain }); const n = state.nums[b.id] || {}; const L = '\\label{' + LBL(b.id) + '}';
  let out = '';
  switch (b.type) {
    case 'h1': case 'h2': case 'h3': { const lv = +b.type[1] - (state.minH || 1); out = '\\' + ['section', 'subsection', 'subsubsection', 'paragraph'][Math.max(0, lv)] + '{' + inl(b.text, ctx) + '}' + L; break; }
    case 'math': out = '\\begin{equation}' + L + '\n' + mathBlockTex(b.text) + '\n\\end{equation}'; break;
    case 'box': {
      const K = KINDS[b.kind] || KINDS.rmk; const body = C.noteToLatex(b.text || '', ctx);
      if (opt.plain && b.kind === 'prob' && b.no) { out = '\\renewcommand{\\nbprobno}{' + inl(String(b.no), ctx) + '}\\begin{nbprobx}' + (b.title ? '[' + inl(b.title, ctx) + ']' : '') + L + '\n' + body + '\n\\end{nbprobx}'; break; }
      if (opt.plain) { const env = b.kind === 'proof' ? 'proof' : b.kind === 'sol' ? 'proof' : 'nb' + (KINDS[b.kind] ? b.kind : 'rmk'); const ttl = b.kind === 'sol' ? (b.title ? 'Solution (' + inl(b.title, ctx) + ')' : 'Solution') : b.kind === 'proof' ? (b.title ? 'Proof ' + inl(b.title.replace(/@\[([^\]]+)\]/g, (x, id) => ((state.nums[id] || {}).label || '')), ctx) : '') : b.title ? inl(b.title, ctx) : ''; out = '\\begin{' + env + '}' + (ttl ? '[' + ttl + ']' : '') + L + '\n' + body + '\n\\end{' + env + '}'; break; }
      if (b.kind === 'proof') { const m = (b.title || '').match(/^\s*(?:of\s+)?@\[([^\]]+)\]\s*$/); out = '\\begin{proof}[{' + (m ? 'Proof of ' + ((state.nums[m[1]] || {}).label || 'result').replace(/§/g, '\\S ') : b.title ? 'Proof (' + inl(b.title, ctx) + ')' : 'Proof') + '}]\\phantomsection' + L + '\n' + body + '\n\\end{proof}'; break; }
      const head = (K.num ? K.label + ' ' + n.num : K.label) + (b.title ? ' \\ \\textnormal{(' + inl(b.title, ctx) + ')}' : '');
      const heavy = ['def', 'thm', 'prop', 'lem', 'cor', 'conj', 'prob'].includes(b.kind);
      out = '\\begin{' + (heavy ? 'nbbox' : 'nbsoft') + '}{' + head + '}{nb' + (KINDS[b.kind] ? b.kind : 'rmk') + '}\\phantomsection' + L + '\n' + body + '\n\\end{' + (heavy ? 'nbbox' : 'nbsoft') + '}';
      if (b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.note) out += '\n\\begin{nbsoft}{Answer}{nbex}\n' + C.noteToLatex(b.marks.ask.note, ctx) + '\n\\end{nbsoft}';
      break;
    }
    case 'code': { const lang = LST[b.lang || '']; out = '\\begin{lstlisting}' + (lang ? '[language=' + lang + ']' : '') + '\n' + String(b.text || '').replace(/[‘’′]/g, "'").replace(/[“”″]/g, '"').replace(/–/g, '-').replace(/—/g, '--').replace(/\u00a0/g, ' ').replace(/[\s\S]*/, codeAscii) + '\n\\end{lstlisting}'; break; }
    case 'table': { const rows = rowsOf(b); if (!rows.some(r => r.some(c => c))) break; const nc = Math.max(...rows.map(r => r.length)); const row = r => r.concat(Array(nc - r.length).fill('')).map(c => inl(c, ctx)).join(' & ') + ' \\\\';
      out = '\\begin{center}\\begin{tabular}{' + 'l'.repeat(nc) + '}\\toprule\n' + row(rows[0]) + '\\midrule\n' + rows.slice(1).map(row).join('\n') + '\n\\bottomrule\\end{tabular}\\end{center}'; break; }
    case 'page': if (Ink.has(b.ink)) out = '\\begin{center}\\includegraphics[width=\\linewidth]{images/' + b.id + '.png}\\end{center}\\clearpage'; break;
    case 'image': case 'ink': {
      const has = b.type === 'ink' ? Ink.has(b.ink) : b.img && (b.img.asset || b.img.data); if (!has) break;
      if (b.type === 'ink' && (b.ink.shapes || []).length && !Ink.pics(b.ink).length) { out = '\\begin{center}\\phantomsection' + L + '\n' + Ink.tikz(b.ink, (t) => inl(t, ctx)) + '\\\\[4pt]\n{\\small\\textbf{' + (n.label || 'Figure') + '.} ' + inl(b.ink.cap || '', ctx) + '}\n\\end{center}'; break; }
      const cap = b.type === 'ink' ? (b.ink.cap || '') : (b.img.cap || ''); const w = b.type === 'ink' ? 0.9 : ((b.img.w || 100) / 100);
      out = '\\begin{center}\\phantomsection' + L + '\n\\includegraphics[width=' + w.toFixed(2) + '\\linewidth]{images/' + b.id + ((opt.ext && opt.ext[b.id]) || '.png') + '}\\\\[2pt]\n{\\small\\textbf{' + (n.label || 'Figure') + '.} ' + inl(cap, ctx) + '}\n\\end{center}'; break;
    }
    case 'widget': out = '\\begin{nbsoft}{Interactive (open the notebook to use it)}{nbrmk}' + C.noteToLatex(b.ask || '', ctx) + '\\end{nbsoft}'; break;
    case 'divider': out = '\\par\\noindent\\rule{\\linewidth}{0.4pt}\\par'; break;
    default: out = C.noteToLatex(b.text || '', ctx); if (out === '\\mbox{}') out = '';
  }
  if (b.aside && out) out = '\\begin{nbaside}{Aside' + (b.aside.t ? ', added ' + new Date(b.aside.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '') + '}\n' + out + '\n\\end{nbaside}';
  const mk = Object.keys(b.marks || {}).filter(k => MARKS[k] && !b.marks[k].done && k !== 'redo'); // “Redo” is a private study mark: never exported
  if (mk.length && out && opt.marks !== false) out = '\\marginpar{\\footnotesize\\color{nbask}' + mk.map(k => MARKS[k].label).join(', ') + '}' + out;
  if (opt.comments !== false) for (const c of (b.comments || [])) if (!c.resolved && c.text) out += '\n\\begin{nbcomment}{' + (c.who === 'claude' ? 'Claude' : 'My note') + '}' + (c.quote ? '\\textit{``' + inl(cutQuote(c.quote).replace(/^([-*•#>]|\d+[.)])\s+/, ''), ctx) + "''} --- " : '') + C.noteToLatex(c.text, ctx) + (c.replies || []).map(r => '\\par\\textbf{' + (r.who === 'claude' ? 'Claude' : 'Me') + ':} ' + C.noteToLatex(r.text, ctx)).join('') + '\\end{nbcomment}';
  return out;
}
const TEX_PRE = String.raw`\documentclass[11pt]{article}
\usepackage{tikz}\usetikzlibrary{arrows.meta}
\newcommand{\dimn}[1]{\textcolor{gray}{#1}}
\usepackage[letterpaper,margin=1in,marginparwidth=0.8in]{geometry}
\usepackage[T1]{fontenc}
\usepackage{lmodern}
\usepackage{amsmath,amssymb,amsthm,mathtools}
\usepackage{xcolor,graphicx,enumitem,booktabs}
\usepackage[normalem]{ulem}
\usepackage{soul}
\usepackage[most]{tcolorbox}
\usepackage{listings}
\usepackage[colorlinks=true,linkcolor=blue!45!black,urlcolor=blue!45!black]{hyperref}
\setlength{\parindent}{0pt}\setlength{\parskip}{5pt}
\definecolor{nbdef}{HTML}{2F6F9F}\definecolor{nbthm}{HTML}{34495E}\colorlet{nbprop}{nbthm}\colorlet{nblem}{nbthm}\colorlet{nbcor}{nbthm}\colorlet{nbconj}{nbthm}
\definecolor{nbex}{HTML}{2E7D32}\colorlet{nbpencil}{nbex}\definecolor{nbwarn}{HTML}{B3261E}\colorlet{nbfix}{nbwarn}\definecolor{nbrmk}{HTML}{6B7682}\colorlet{nbintu}{nbrmk}\definecolor{nbmotiv}{HTML}{9A6200}\colorlet{nbsum}{nbthm}\definecolor{nbask}{HTML}{B85F00}\definecolor{nbnote}{HTML}{7A3E9D}\definecolor{nbread}{HTML}{2F5D8A}
\colorlet{nbproof}{nbrmk}\colorlet{nbprob}{nbread}\colorlet{nbclaim}{nbthm}\colorlet{nbsol}{nbread}
\definecolor{hlyellow}{HTML}{FCE38A}\definecolor{hlgreen}{HTML}{C3E8B5}\definecolor{hlpink}{HTML}{FBC4D6}\definecolor{hlblue}{HTML}{C4DEFA}
\colorlet{hly}{hlyellow}\colorlet{hlg}{hlgreen}\colorlet{hlp}{hlpink}\colorlet{hlb}{hlblue}
\soulregister{\textbf}{1}\soulregister{\emph}{1}\soulregister{\texttt}{1}\soulregister{\uline}{1}
\newcommand{\hlc}[2][yellow]{{\sethlcolor{hl#1}\hl{#2}}}
\newcommand{\askq}[1]{{\color{nbask}\textbf{[?]}~\uline{#1}}}
\newtcolorbox{nbbox}[2]{enhanced,breakable,colback=#2!5,colframe=#2,boxrule=0.5pt,arc=2pt,left=6pt,right=6pt,top=4pt,bottom=4pt,fonttitle=\bfseries\small,coltitle=white,title={#1}}
\newtcolorbox{nbsoft}[2]{enhanced,breakable,colback=#2!4,colframe=#2!70,boxrule=0pt,leftrule=2.5pt,arc=0pt,left=6pt,right=6pt,top=3pt,bottom=3pt,before upper={\textcolor{#2}{\textbf{#1.}}\ }}
\newtcolorbox{nbcomment}[1]{enhanced,breakable,colback=nbnote!5,colframe=nbnote!70,boxrule=0.4pt,arc=2pt,left=4pt,right=4pt,top=2pt,bottom=2pt,fontupper=\small,before upper={\textcolor{nbnote}{\textbf{#1.}}\ }}
\newtcolorbox{nbaside}[1]{enhanced,breakable,colback=white,colframe=nbnote!60,boxrule=0.5pt,arc=2pt,borderline={0.5pt}{0pt}{nbnote!60,dashed},frame hidden,left=6pt,right=6pt,top=3pt,bottom=3pt,before upper={\textcolor{nbnote}{\small\textit{#1}}\par}}
\lstset{basicstyle=\ttfamily\small,breaklines=true,frame=single,rulecolor=\color{black!20},backgroundcolor=\color{black!3},columns=fullflexible,keepspaces=true,showstringspaces=false}
\newcommand{\E}{\mathbb{E}}\newcommand{\R}{\mathbb{R}}\newcommand{\N}{\mathbb{N}}\newcommand{\Z}{\mathbb{Z}}\newcommand{\Q}{\mathbb{Q}}\providecommand{\PP}{\mathbb{P}}
\newcommand{\iid}{\overset{\text{iid}}{\sim}}\newcommand{\indep}{\perp\!\!\!\perp}\newcommand{\eqd}{\overset{d}{=}}
\newcommand{\Var}{\mathrm{Var}}\newcommand{\Cov}{\mathrm{Cov}}\newcommand{\Corr}{\mathrm{Corr}}
`;
function texPlainDefs() {
  return '\\theoremstyle{plain}' + ['thm', 'prop', 'lem', 'cor', 'conj', 'claim'].map(k => '\\newtheorem{nb' + k + '}' + (k === 'thm' ? '' : '[nbthm]') + '{' + KINDS[k].label + '}').join('') + '\n\\theoremstyle{definition}' + ['def', 'ex', 'pencil'].map(k => '\\newtheorem{nb' + k + '}[nbthm]{' + KINDS[k].label + '}').join('') + '\\newtheorem{nbprob}{Problem}\\newcommand{\\nbprobno}{}\\newtheorem*{nbprobx}{Problem \\nbprobno}\n\\theoremstyle{remark}' + Object.keys(KINDS).filter(k => !KINDS[k].num && !['proof', 'sol'].includes(k)).map(k => '\\newtheorem*{nb' + k + '}{' + KINDS[k].label + '}').join('') + '\n';
}
// an imported .tex keeps its own preamble; add only the packages / commands the notebook's blocks need
function texCompat(pre, body, opt) {
  const has = (name) => new RegExp('\\\\(?:usepackage|RequirePackage)\\s*(?:\\[[^\\]]*\\])?\\s*\\{[^}]*\\b' + name + '\\b[^}]*\\}').test(pre);
  const need = [];
  const want = (name, test, optn) => { if (test && !has(name)) need.push('\\usepackage' + (optn ? '[' + optn + ']' : '') + '{' + name + '}'); };
  want('amsmath', /\\begin\{(aligned|equation)|\\operatorname|\\text\{|\\boldsymbol|\\eqref|\\dfrac|\\tfrac|\\binom/.test(body));
  want('amssymb', /\\mathbb|\\mathfrak|\\geqslant|\\leqslant|\\varnothing/.test(body));
  want('amsthm', /\\begin\{(proof|nb)/.test(body));
  want('enumitem', /\\begin\{(itemize|enumerate)\}\[/.test(body));
  want('graphicx', /\\includegraphics/.test(body));
  want('booktabs', /\\(toprule|midrule|bottomrule)/.test(body));
  want('listings', /\\begin\{lstlisting\}/.test(body) || !opt.plain);
  want('xcolor', /\\(textcolor|color|colorbox)\b|nb[a-z]+!/.test(body) || !opt.plain);
  want('soul', /\\hl\b|\\hlc\b/.test(body) || !opt.plain);
  want('ulem', /\\uline/.test(body), 'normalem');
  want('tikz', /\\begin\{tikzpicture\}/.test(body));
  want('tcolorbox', !opt.plain, 'most');
  want('hyperref', /\\hyperref|\\href|\\phantomsection/.test(body));
  if (/\\begin\{tikzpicture\}/.test(body)) need.push('\\usetikzlibrary{arrows.meta}');
  // the notebook's own shorthands, only where the file doesn't define them
  const lines = TEX_PRE.split('\n');
  const prov = lines.filter(l => /^\\newcommand|^\\providecommand/.test(l)).map(l => l.replace(/\\newcommand/g, '\\providecommand'));
  const style = opt.plain ? [] : lines.filter(l => /^\\(definecolor|colorlet|newtcolorbox|soulregister|lstset)/.test(l));
  return '% ---- added by Lecture Notebook\n' + need.concat(prov, style).join('\n') + '\n' + (opt.plain ? texPlainDefs() : '');
}
// characters LaTeX's text fonts don't have (✓, emoji, …) stop pdflatex with an error: each one used gets a meaning in the preamble
const TEX_UNI = { '✓': '\\ensuremath{\\checkmark}', '✔': '\\ensuremath{\\checkmark}', '✗': '\\ensuremath{\\times}', '✘': '\\ensuremath{\\times}', '★': '\\ensuremath{\\bigstar}', '☆': '\\ensuremath{\\star}', '□': '\\ensuremath{\\square}', '☐': '\\ensuremath{\\square}', '■': '\\ensuremath{\\blacksquare}', '•': '\\textbullet{}', '●': '\\textbullet{}', '✦': '\\ensuremath{\\star}', '\u200b': '', '\u2060': '', '\ufe0f': '',
  '−': '\\ensuremath{-}', '⟺': '\\ensuremath{\\Longleftrightarrow}', '⟹': '\\ensuremath{\\Longrightarrow}', '⇐': '\\ensuremath{\\Leftarrow}', '↔': '\\ensuremath{\\leftrightarrow}', '↑': '\\ensuremath{\\uparrow}', '↓': '\\ensuremath{\\downarrow}', '∎': '\\ensuremath{\\blacksquare}', '⚠': '\\ensuremath{\\triangle}', '⟨': '\\ensuremath{\\langle}', '⟩': '\\ensuremath{\\rangle}', '∣': '\\ensuremath{\\mid}', '∥': '\\ensuremath{\\parallel}', '⋯': '\\ensuremath{\\cdots}', 'ᵢ': '\\ensuremath{{}_{i}}', 'ⱼ': '\\ensuremath{{}_{j}}', 'ₙ': '\\ensuremath{{}_{n}}' };
[...'₀₁₂₃₄₅₆₇₈₉'].forEach((c, i) => { TEX_UNI[c] = '\\ensuremath{{}_{' + i + '}}'; }); [...'⁰⁴⁵⁶⁷⁸⁹'].forEach((c, i) => { TEX_UNI[c] = '\\ensuremath{{}^{' + [0, 4, 5, 6, 7, 8, 9][i] + '}}'; }); [...'①②③④⑤⑥⑦⑧⑨'].forEach((c, i) => { TEX_UNI[c] = '\\textcircled{\\scriptsize ' + (i + 1) + '}'; });
// letter + accent (Ẑ, ŷ typed in two characters): [in text, in math]
const TEX_ACC = { '\u0300': ['`', 'grave'], '\u0301': ["'", 'acute'], '\u0302': ['^', 'hat'], '\u0303': ['~', 'tilde'], '\u0304': ['=', 'bar'], '\u0306': ['u', 'breve'], '\u0307': ['.', 'dot'], '\u0308': ['"', 'ddot'], '\u030a': ['r', 'mathring'], '\u030c': ['v', 'check'], '\u0323': ['d', ''], '\u0331': ['b', 'underline'] };
let texLost = new Set(); // characters LaTeX got a “?” for, to say so
const lostMsg = () => texLost.size ? 'LaTeX has no ' + [...texLost].slice(0, 6).join(' ') + ' (now “?”)' : '';
function uniTex(c) {
  if (TEX_UNI[c] != null) return TEX_UNI[c]; if (/[\u0300-\u036f\ue000-\uf8ff]/.test(c)) return ''; // (a lone accent, a sign only one PDF's font has)
  const d = c.normalize('NFD'), a = d.length === 2 && /[A-Za-z]/.test(d[0]) && TEX_ACC[d[1]]; if (a) return '\\ifmmode\\' + (a[1] || 'mathrm') + '{' + d[0] + '}\\else\\' + a[0] + '{' + d[0] + '}\\fi';
  const m = C.mathToLatex(c).trim(); if (/^[\\\x20-\x7e]+$/.test(m)) return '\\ensuremath{' + m + '}';
  texLost.add(c); return '?';
}
const CODE_ASCII = { '─': '-', '━': '-', '═': '=', '│': '|', '┃': '|', '║': '|', '−': '-', '…': '...', '→': '->', '←': '<-', '⇒': '=>', '≤': '<=', '≥': '>=', '≠': '!=', '•': '*', '·': '.', '×': 'x', '█': '#', '▶': '>', '◀': '<', '►': '>', '◄': '<', '▼': 'v', '▲': '^' };
const codeAscii = t => t.replace(/[^\x09\x0a\x20-\x7e]/gu, c => { if (CODE_ASCII[c]) return CODE_ASCII[c]; if (/[\u2500-\u257f]/.test(c)) return '+'; const d = c.normalize('NFD')[0]; if (/[\x20-\x7e]/.test(d)) return d; texLost.add(c); return '?'; });
function texUni(body) {
  const l = [...new Set(body.match(/[^\x00-\x7f\u00a0-\u017f\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/gu) || [])];
  return l.length ? '\\ifdefined\\DeclareUnicodeCharacter' + l.map(c => '\\DeclareUnicodeCharacter{' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '}{' + uniTex(c) + '}').join('') + '\\fi\n' : '';
}
function docLatex(opt) {
  opt = opt || {}; texLost = new Set();
  const m = state.docs.get(state.docId) || {};
  computeNums();
  state.minH = Math.min(4, ...ordered().filter(b => /^h[123]$/.test(b.type)).map(b => +b.type[1]));
  const T = m.tex && m.tex.pre ? m.tex : null;
  let body = '';
  // an imported chunk of LaTeX is reused exactly only if none of its blocks changed; otherwise every block of it is written fresh
  const exact = new Set(); { const L = ordered(); let ch = []; const fl = () => { if (ch.length && ch.every(b => b.texSig === NBH.texSigOf(b))) ch.forEach(b => exact.add(b.id)); ch = []; };
    for (const b of L) { if (b.tex != null) { fl(); ch = [b]; } else if (b.texPart && ch.length) ch.push(b); else fl(); } fl(); }
  for (const b of ordered()) {
    if (opt.noAsides && b.aside) continue;
    let out;
    if (T && exact.has(b.id)) out = b.texPart ? '' : b.tex;
    else out = blockLatex(b, opt);
    const pre = T && b.texPre ? b.texPre : '';
    if (pre) body += pre + '\n\n';
    if (out) body += out + '\n\n';
  }
  body = body.replace(/([A-Za-z])([\u0300-\u0331])/g, (x, l, a) => { const c = x.normalize('NFC'), t = TEX_ACC[a]; return c.length === 1 ? c : t && t[1] ? '\\ensuremath{\\' + t[1] + '{' + l + '}}' : l; });
  if (T) return T.pre.replace(/\s+$/, '') + '\n' + texCompat(T.pre, body, opt) + texUni(body) + '\n\\begin{document}\n\n' + body + (T.post ? T.post + '\n\n' : '') + '\\end{document}\n';
  let t = TEX_PRE + (opt.plain ? texPlainDefs() : '') + texUni((m.title || '') + (m.course || '') + body) + '\\title{' + inl(m.title || 'Notes', texCtx()) + '}\\author{' + inl(m.course || '', texCtx()) + '}\\date{' + new Date(m.updated || Date.now()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + '}\n\\begin{document}\n\\maketitle\n\n';
  return t + body + '\\end{document}\n';
}
// → true once the file is saved (or handed to the browser's download); false if it was declined or failed
async function saveFile(name, data) {
  const said = /_latex\w*\.zip$/.test(name) ? 'LaTeX' : name;
  let dl = null; try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) {}
  if (dl) { try { await dl.save({ filename: name, data }); toast('Saved ' + said); return true; } catch (e) { if (e && e.code === 'declined') return false; } }
  // no download service here (or it failed): the browser's own download
  try { const blob = data instanceof Blob ? data : new Blob([data]); const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; a.rel = 'noopener'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('Downloading ' + said); return true; }
  catch (e) { toast(/\.zip$/i.test(name) ? 'Couldn’t save the file here — use Copy LaTeX instead.' : /\.pdf$/i.test(name) ? 'Couldn’t save the PDF here.' : 'Couldn’t save the file.'); return false; }
}
async function exportZip(opt) {
  const zip = new JSZip(); const ext = {};
  for (const b of ordered()) {
    try {
      if (b.type === 'image' && b.img && (b.img.asset || b.img.data)) { const blob = await (await fetch(imgSrc(b.img))).blob(); ext[b.id] = blob.type === 'image/jpeg' ? '.jpg' : '.png'; zip.file('images/' + b.id + ext[b.id], blob); }
      if (b.type === 'ink' && Ink.has(b.ink) && (!(b.ink.shapes || []).length || Ink.pics(b.ink).length)) { zip.file('images/' + b.id + '.png', await Ink.png(b.ink, 2)); ext[b.id] = '.png'; }
      if (b.type === 'page' && Ink.has(b.ink)) { zip.file('images/' + b.id + '.png', await Ink.png(b.ink, 2, { keepBg: true })); }
    } catch (e) {}
  }
  const m = state.docs.get(state.docId) || {};
  zip.file('notes.tex', docLatex(Object.assign({ ext }, opt || {})));
  if (!opt || !opt.plain) zip.file('notebook.json', JSON.stringify({ meta: clone(m), blocks: ordered().map(b => clone(b)) }, null, 1));
  zip.file('README.txt', 'Compile notes.tex with pdflatex (twice, for references) — e.g. upload the whole folder to Overleaf.\n');
  const blob = await zip.generateAsync({ type: 'blob' });
  const o = opt || {}; if (await saveFile(((m.title || 'notes').replace(/\//g, '-').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'notes') + '_latex' + (o.plain ? '_handin' : o.noAsides ? '_clean' : '') + '.zip', blob) && texLost.size) toast(lostMsg());
}
// write the clipboard right now (inside the key press or click that asked for it): works in frames that refuse the async clipboard
function copyNow(t, html) {
  let ok = false; const ae = document.activeElement;
  const ta = document.createElement('textarea'); ta.value = t; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; document.body.appendChild(ta); ta.select();
  const h = ev => { if (!ev.clipboardData) return; ev.clipboardData.setData('text/plain', t); if (html) ev.clipboardData.setData('text/html', html); ev.preventDefault(); ev.stopImmediatePropagation(); ok = true; };
  document.addEventListener('copy', h, true); try { document.execCommand('copy'); } catch (e) {} document.removeEventListener('copy', h, true);
  ta.remove(); if (ae && ae !== document.body && ae.focus) { try { ae.focus({ preventScroll: true }); } catch (e) {} }
  return ok;
}
async function copyText(t, msg, html) {
  try { if (html && window.ClipboardItem && navigator.clipboard.write) await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]); else await navigator.clipboard.writeText(t); toast(msg || 'Copied'); }
  catch (e) { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); const h = ev => { if (!ev.clipboardData) return; ev.clipboardData.setData('text/plain', t); if (html) ev.clipboardData.setData('text/html', html); ev.preventDefault(); ev.stopImmediatePropagation(); };
    document.addEventListener('copy', h, true); try { document.execCommand('copy'); toast(msg || 'Copied'); } catch (e2) { toast('Couldn’t copy'); } document.removeEventListener('copy', h, true); ta.remove(); }
}
function exportItems() {
  if (isInkDoc()) return [tile('pdf', 'PDF', '', { fn: () => exportInkPdf() })];
  // in Recall, PDF is the sheet you see: its own print page
  const pdfFn = () => document.body.classList.contains('recallmode') ? setTimeout(() => { if (document.activeElement) document.activeElement.blur(); window.print(); }, 50) : exportNotesPdfDialog();
  const kept = () => { try { return JSON.parse(lsGet('nb.npdfopts') || '{}'); } catch (e) { return {}; } };
  let hand = !!kept().handin; const opt = () => hand ? { plain: true, noAsides: true, comments: false, marks: false } : {}; // (the switch, kept, and the same one as in the PDF dialog: no comments, marks or asides)
  return [tile('pdf', 'PDF', '', { fn: pdfFn }), tile('tex', 'LaTeX', 'A .zip for Overleaf', { fn: () => exportZip(opt()) }), tile('copy', 'Copy', 'Copy as LaTeX', { fn: () => { const t = docLatex(opt()); copyText(t, 'LaTeX copied. ' + (lostMsg() || 'Paste it into Overleaf.')); } }), { sep: 1 },
    { row: () => '<button data-r="hand" class="swrow" role="menuitemcheckbox" aria-checked="' + hand + '" title="Without comments, marks or asides">To hand in<i class="sw"></i></button>', act: () => { hand = !hand; lsSet('nb.npdfopts', JSON.stringify(Object.assign(kept(), { handin: hand }))); } }];
}

setTimeout(() => (window.requestIdleCallback || (f => f()))(() => pdfKatexCss().catch(() => {})), 4000); // kept from the start, so a PDF can be made offline

// what app.js may use of this file
return {
  parseRange, makePdf, exportInkPdf, inl, blockLatex, TEX_PRE, docLatex, saveFile, exportZip, copyNow, copyText, exportItems
};
};
