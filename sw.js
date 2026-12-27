/* The notebook without a connection. Online, every file comes from the network, so an update shows on the next load, and a copy is kept.
   When the page itself doesn't answer within WAIT (no network, or a lecture hall's), it and everything it asks for come from the kept copies:
   all from one side, so an old page never meets new scripts. Notes are not here: they are in the browser's database (js/web.js). */
const KEEP = 'nb-files-1', WAIT = 4000, FONTS = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;
const kept = new Set(); // pages that opened from the kept copies

const save = async (req, res) => { if (!res || !(res.ok || res.type === 'opaque') || res.redirected) return; const c = await caches.open(KEEP), old = await c.match(req), tag = res.headers.get('etag'); if (!old || !tag || old.headers.get('etag') !== tag) await c.put(req, res); };
const name = (q) => q.mode === 'navigate' ? q.url.replace(/[?#].*/, '').replace(/index\.html$/, '') : q; // one copy of a page, whatever its address ends in
const copy = (req) => caches.match(req, { ignoreSearch: !FONTS.test(req.url || req) });
const net = async (req, e) => { const r = await fetch(req); const c = r.clone(); e.waitUntil(save(name(req), c).catch(() => {})); return r; };

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil((async () => { // the page and what it names, and the fonts of formulas; PDFs' parts and the pen are kept when first used
    const c = await caches.open(KEEP), page = await fetch('./'), css = await fetch('css/katex.css');
    const names = [...(await page.clone().text()).matchAll(/<(?:script|link)[^>]*?(?:src|href)="(?!https?:)([^"]+)"/g)].map(m => m[1]);
    const fonts = [...(await css.clone().text()).matchAll(/url\(["']?([^"')]+\.woff2)/g)].map(m => new URL(m[1], new URL('css/', self.registration.scope)).href);
    await c.put('./', page); await c.addAll([...new Set([...names, ...fonts])]);
  })());
});
self.addEventListener('activate', (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^nb-files-/.test(k) && k !== KEEP) await caches.delete(k); await self.clients.claim(); })()));

async function page(e) {
  const load = net(e.request, e), late = new Promise(ok => setTimeout(ok, WAIT));
  const r = await Promise.race([load.catch(() => null), late]); if (r) return r;
  const c = await copy(name(e.request)); if (!c) return load;
  kept.add(e.resultingClientId); load.catch(() => {}); return c;
}
async function file(e) {
  if (kept.has(e.clientId)) { const c = await copy(e.request); if (c) return c; }
  try { return await net(e.request, e); } catch (err) { const c = await copy(e.request); if (c) return c; throw err; }
}
self.addEventListener('fetch', (e) => {
  const q = e.request, mine = q.url.startsWith(self.registration.scope); if (q.method !== 'GET' || q.headers.has('range') || !(mine || FONTS.test(q.url))) return;
  e.respondWith(q.mode === 'navigate' ? page(e) : file(e));
});
