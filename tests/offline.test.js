// Opening without a connection (sw.js), and the page inside the App Store app: `node tests/offline.test.js` (needs Playwright).
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
let mode = 'on', edit = null; // on: answers · off: the line is dead · slow: never answers
const serve = () => new Promise(ok => { const s = http.createServer((q, r) => { if (mode === 'off') return q.socket.destroy(); if (mode === 'slow') return;
  let f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0])); if (f.endsWith(path.sep)) f += 'index.html';
  fs.readFile(f, (e, d) => { if (!e && edit && f.endsWith('index.html')) d = Buffer.from(edit(String(d))); r.writeHead(e ? 404 : 200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(e ? '' : d); }); }).listen(0, () => ok(s)); });
(async () => {
  const s = await serve(), url = 'http://localhost:' + s.address().port + '/', b = await chromium.launch(); let bad = 0;
  const T = async (name, fn) => { mode = 'on'; edit = null; const c = await b.newContext(), g = await c.newPage(); await c.route(/fonts\.g/, r => r.abort()); try { await fn(g, c); console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n    ', e.message); } await c.close(); };
  const title = g => g.waitForFunction(() => document.querySelector('#dtitle').value && document.querySelectorAll('#blocks .blk').length, null, { timeout: 15000 }).then(() => g.inputValue('#dtitle'));
  const kept = g => g.evaluate(async () => { const r = await navigator.serviceWorker.ready; const w = r.active; if (w.state !== 'activated') await new Promise(ok => w.addEventListener('statechange', () => w.state === 'activated' && ok())); });
  await T('after one visit it opens with no connection, notes and formulas included', async g => {
    await g.goto(url + '?sw'); await title(g); await kept(g); mode = 'off'; await g.goto(url); assert.equal(await title(g), 'Start here'); assert(await g.locator('#blocks .katex').count());
    assert(await g.evaluate(() => document.fonts.load('16px KaTeX_Main').then(l => l.length > 0)), 'formula fonts');
  });
  await T('a connection that never answers: the kept copy after a few seconds', async g => {
    await g.goto(url + '?sw'); await title(g); await kept(g); mode = 'slow'; const t = Date.now(); await g.goto(url, { waitUntil: 'commit' }); assert.equal(await title(g), 'Start here'); assert(Date.now() - t < 12000, 'took ' + (Date.now() - t));
  });
  await T('an update shows on the next load, and is what is kept', async g => {
    await g.goto(url + '?sw'); await title(g); await kept(g); edit = h => h.replace('<html ', '<html data-new="1" '); await g.goto(url + '?x=1'); assert(await g.locator('html[data-new]').count()); await title(g); await g.waitForTimeout(300); mode = 'off'; await g.goto(url); assert(await g.locator('html[data-new]').count());
  });
  await T('localhost without ?sw keeps nothing', async g => { await g.goto(url); await title(g); assert.equal(await g.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0); });
  // ---- the app: a stand-in for its Swift part (app/ios/App/App/Notebook.swift)
  const app = (c, o = {}) => c.addInitScript(o => { window.__calls = []; window.Capacitor = { isNativePlatform: () => true, nativePromise: async (p, m, a) => { window.__calls.push([m, a]); if (m === 'save') return { saved: !o.cancel }; if (m === 'google') { if (!a.ask && o.out) throw { code: 'SIGN_IN' }; return { token: 'T', expires: 3600 }; } return {}; } }; }, o);
  const calls = (g, m) => g.evaluate(m => window.__calls.filter(c => c[0] === m).map(c => c[1]), m);
  await T('in the app: a file is handed over in pieces, printing is the system’s, nothing is kept for offline', async (g, c) => {
    await app(c); await g.goto(url + '?sw'); await title(g);
    await g.evaluate(async () => (await window.claude.use('downloads')).save({ filename: 'a.zip', data: new Blob([new Uint8Array(7 << 20)]) })); const S = await calls(g, 'save');
    assert.deepEqual(S.map(x => [x.first, x.last]), [[true, false], [false, false], [false, true]]); assert.equal(S.reduce((n, x) => n + Buffer.from(x.data, 'base64').length, 0), 7 << 20);
    await g.evaluate(() => window.print()); assert.equal((await calls(g, 'print')).length, 1); assert.equal(await g.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
  });
  await T('in the app: closing the Save sheet counts as declined', async (g, c) => { await app(c, { cancel: true }); await g.goto(url); await title(g); assert.equal(await g.evaluate(async () => (await window.claude.use('downloads')).save({ filename: 'a', data: 'x' }).catch(e => e.code)), 'declined'); });
  await T('in the app: an AI gets nothing before you allow it, once', async (g, c) => {
    await app(c); let sent = 0; await c.route(/api\.anthropic\.com/, r => { sent++; r.fulfill({ status: 500, body: '{}' }); }); await g.goto(url); await title(g); await g.evaluate(() => localStorage.setItem('nb.web.anthropicKey', 'sk-ant-x'));
    const go = () => g.evaluate(() => { window.__r = window.claude.use('sample').then(s => s('hi')).catch(e => e.code); }); await go(); await g.waitForSelector('.wdlg'); assert.match(await g.innerText('.wdlg'), /Send to Anthropic/); await g.click('.wdlg [data-a=no]'); assert.equal(await g.evaluate(() => window.__r), 'declined'); assert.equal(sent, 0);
    await go(); await g.click('.wdlg [data-a=yes]'); await g.waitForFunction(() => localStorage.getItem('nb.web.aiOk.anthropic')); await g.waitForTimeout(300); assert(sent > 0);
  });
  await T('in the app: Settings has no Drive without a client ID, and no talk of billing', async (g, c) => {
    await app(c); await c.route(/config\.js/, r => r.fulfill({ contentType: 'text/javascript', body: 'window.NB_CONFIG={}' })); await g.goto(url); await title(g); await g.evaluate(() => window.__web.settings()); const t = await g.innerText('.wdlg'); assert(!/Billing|Client|Connect Drive|browser/i.test(t), t); assert.match(t, /Save file/);
  });
  await T('in the app: Drive signs in through the system, then quietly', async (g, c) => {
    await app(c, { out: true }); await c.route(/config\.js/, r => r.fulfill({ contentType: 'text/javascript', body: 'window.NB_CONFIG={googleIosClientId:"1-a.apps.googleusercontent.com"}' })); await c.route(/googleapis\.com\/drive/, r => r.fulfill({ json: { files: [], id: 'f' } })); await g.goto(url); await title(g);
    await g.evaluate(() => window.__web.settings('drive')); await g.click('[data-x=gin]'); await g.waitForFunction(() => window.__web.drive.connected()); const [a] = await calls(g, 'google'); assert.equal(a.ask, true); assert.equal(a.clientId, '1-a.apps.googleusercontent.com'); assert.equal(await g.locator('script[src*="accounts.google"]').count(), 0);
  });
  await b.close(); s.close(); process.exit(bad ? 1 : 0);
})();
