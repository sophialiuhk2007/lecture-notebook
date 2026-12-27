// First launch: a lecture is written into the notebook's database, and what the page needs from the app is tried.
const out = {}, t = new Date().toISOString(), db = await window.claude.use('db'), id = 'd-check0001';
const B = [
  ['p', 'Averages of many independent draws settle down. How fast, and to what?'],
  ['box:def', 'Random variables $X_1, X_2, \\dots$ are **iid** when they are independent and share one distribution, with mean $\\mu$ and variance $\\sigma^2$.', 'Independent, identically distributed'],
  ['box:thm', 'If $\\sigma^2 < \\infty$, then $$\\frac{\\sqrt{n}\\,(\\bar X_n - \\mu)}{\\sigma} \\xrightarrow{d} N(0, 1).$$', 'Central limit theorem'],
  ['p', 'So $\\bar X_n$ is off by about $\\sigma/\\sqrt{n}$: four times the data halves the error.'],
  ['box:ex', 'Toss a fair coin 100 times. The share of heads has standard deviation $\\sqrt{0.25/100} = 0.05$.', 'Coin tosses'],
  ['h2', 'Next time'], ['p', '☐ What if the variance is infinite?\n☐ Problem 3, with the delta method'],
];
await db.doc('docs/' + id).set({ id, title: 'The central limit theorem', course: 'Statistics', created: t, updated: t });
for (let i = 0; i < B.length; i++) { const [type, text, title] = B[i], b = { id: 'bcheck' + i, type: type.split(':')[0], text, pos: 1024 * (i + 1), created: t, mv: 2 }; if (type[3] === ':') { b.kind = type.slice(4); b.title = title; } await db.doc('docs/' + id + '/blocks/' + b.id).set(b); }
localStorage.setItem('nb.last', id);
out.app = window.__web.app; out.blocks = document.querySelectorAll('#blocks .blk').length;
await document.fonts.ready; out.fonts = ['16px "IBM Plex Sans"', '16px "Source Serif 4"', '16px KaTeX_Main'].map(f => document.fonts.check(f)).join();
out.top = getComputedStyle(document.querySelector('.app')).paddingTop; out.barTop = document.querySelector('header.bar').getBoundingClientRect().top;
const e = async (k, f) => { try { out[k] = await f(); } catch (x) { out[k] = 'FAILED ' + ((x && x.message) || JSON.stringify(x)); } };
await e('pdfjs', async () => { const m = await import(new URL('pdfjs/pdf.min.js', document.baseURI).href), l = window.pdfjsLib || m; l.GlobalWorkerOptions.workerSrc = new URL('pdfjs/pdf.worker.min.js', document.baseURI).href;
  const d = await l.getDocument({ data: new TextEncoder().encode('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>') }).promise; return d.numPages + ' page'; });
await e('embedpdf', async () => Object.keys(await import(new URL('ep/embedpdf.js', document.baseURI).href)).length > 0);
await e('wasm', async () => { const r = await fetch('ep/pdfium.wasm'); return r.headers.get('content-type') + ' ' + (await r.arrayBuffer()).byteLength; });
await e('savePieces', async () => { await Capacitor.nativePromise('Notebook', 'save', { name: 'a.txt', data: btoa('one'), first: true, last: false }); await Capacitor.nativePromise('Notebook', 'save', { name: 'a.txt', data: btoa('two'), first: false, last: false }); return 'ok'; });
await e('googleSilent', () => Capacitor.nativePromise('Notebook', 'google', { clientId: 'x.apps.googleusercontent.com', scope: 's', ask: false }).then(() => 'FAILED', x => x.code));
return JSON.stringify(out);
