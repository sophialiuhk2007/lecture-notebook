// The same notes on two devices, through Google Drive (js/saving.js, Drive): `python3 -m http.server 8104` here, then `node tests/sync.test.js [name]`.
const assert = require('assert'), F = require('./recall.fixture.js'), only = process.argv[2], all = [], T = (name, fn) => all.push({ name, fn });
// Drive kept in memory, shared by the devices. down: 401 for everyone, as when Google wants a new sign-in
const drive = () => { const files = [], D = { files, down: false, notes: () => files.filter(f => !f.trashed && /notebook\.json$/.test(f.name)) }; const meta = f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.at, createdTime: f.at });
  const put = (m, data) => { const f = { id: 'f' + (files.length + 1), name: m.name, mimeType: m.mimeType || 'application/json', parents: m.parents || [], at: new Date().toISOString(), data }; files.push(f); return f; };
  D.route = async r => { const q = r.request(), u = new URL(q.url()); if (/revoke/.test(u.pathname)) return r.fulfill({ json: {} }); if (D.down) return r.fulfill({ status: 401, body: '' });
    if (q.method() === 'POST' && /upload/.test(u.pathname)) { const t = q.postDataBuffer().toString('utf8'), bd = t.slice(0, t.indexOf('\r\n')), P = t.split(bd).slice(1, 3).map(x => x.slice(x.indexOf('\r\n\r\n') + 4).replace(/\r\n$/, '')); return r.fulfill({ json: meta(put(JSON.parse(P[0]), P[1])) }); }
    if (q.method() === 'POST') return r.fulfill({ json: meta(put(JSON.parse(q.postData()))) });
    const id = u.pathname.split('/files/')[1], f = files.find(x => x.id === id); if (q.method() === 'PATCH') { f.trashed = true; return r.fulfill({ json: meta(f) }); } if (id) return r.fulfill({ contentType: 'application/json', body: f.data });
    const Q = u.searchParams.get('q') || '', nm = (Q.match(/name = '([^']+)'/) || [])[1], par = (Q.match(/'([^']+)' in parents/) || [])[1]; r.fulfill({ json: { files: files.filter(x => !x.trashed && (!nm || x.name === nm) && (!par || x.parents.includes(par))).map(meta) } }); };
  return D; };
const open = async (D, docs) => { const x = await F.open({ docs }), g = x.g; await x.c.route(/googleapis\.com/, D.route); await x.c.addInitScript(() => { localStorage.setItem('nb.web.gClientId', 'x'); if (!sessionStorage.t) { sessionStorage.t = 1; localStorage.setItem('nb.web.gOn', '1'); localStorage.setItem('nb.web.gTok', JSON.stringify({ t: 't', exp: Date.now() + 3.6e6 })); } }); await g.reload(); await g.ready(); await g.waitForTimeout(300);
  g.sync = async () => { await g.evaluate(async () => { const D = window.__nbDrive; if (!D.cfg.auto) { D.cfg.auto = true; D.saveCfg(); } await D.syncAll(false); }); await g.waitForTimeout(250); };
  g.pull = async () => { await g.evaluate(() => window.__nbDrive.pullLinked(false)); await g.waitForTimeout(250); };
  g.titles = () => g.evaluate(() => [...window.NB.state.docs.values()].filter(d => !d.trashed && !d.folder && !d.starter).map(d => d.title).sort());
  g.bin = () => g.evaluate(() => [...window.NB.state.docs.values()].filter(d => d.trashed).map(d => d.title));
  g.type = async (id, t) => { await g.go(id); await g.locator('#blocks .blk-p .view').first().click(); await g.keyboard.press('End'); await g.keyboard.type(t); await g.keyboard.press('Escape'); await g.keyboard.press('Escape'); await g.waitForTimeout(4600); }; // (a note counts as edited after 4 s)
  g.say = id => g.evaluate(async i => JSON.stringify(await window.__nbDrive.localBlocks(i)), id); return x; };
const three = ['Lecture 1: the heat equation', 'Lecture 2: energy methods', 'Lecture 3: the wave equation'];
T('a new device gets every note on the first sync, as it was; nothing goes up twice, and the starter notes stay apart', async (D, a, b) => {
  await a.sync(); const n = D.files.length; await b.sync(); assert.deepEqual(await b.titles(), three); assert.equal(await b.evaluate(() => window.NB.state.docs.get('l2').updated), '2026-11-20T10:00:00.000Z');
  await b.sync(); await a.sync(); assert.equal(D.notes().length, 3, 'no starter notes'); assert(D.files.length === n, 'nothing uploaded again'); assert.deepEqual(await a.titles(), three); assert.equal(await b.evaluate(() => [...window.NB.state.docs.values()].filter(d => d.starter).length), 1);
});
T('writing and new notes travel both ways', async (D, a, b) => {
  await a.sync(); await b.sync(); await b.type('l3', ' from b'); await b.click('#newNoteBtn'); await b.fill('#dtitle', 'Made on b'); await b.waitForTimeout(4600); await b.sync(); await a.pull();
  assert.match(await a.say('l3'), /from b/); assert.deepEqual(await a.titles(), [...three, 'Made on b'].sort()); await a.type('l3', ' and a'); await a.sync(); await b.pull(); assert.match(await b.say('l3'), /and a/);
});
T('changed on both: both versions are kept, once, everywhere', async (D, a, b) => {
  await a.sync(); await b.sync(); await a.type('l3', ' AAA'); await b.type('l3', ' BBB'); await a.sync(); await b.sync(); await a.sync(); await b.sync(); await a.sync();
  for (const g of [a, b]) { const t = await g.titles(); assert.deepEqual(t, [...three, three[2] + ' (other version)'].sort()); const id = await g.evaluate(() => [...window.NB.state.docs.values()].find(d => /other version/.test(d.title)).id); assert.deepEqual([await g.say('l3'), await g.say(id)].map(x => x.match(/AAA|BBB/g).join()).sort(), ['AAA', 'BBB']); }
});
T('Trash travels, and so does taking a note out of it', async (D, a, b) => {
  await a.sync(); await b.sync(); await b.go('l2'); await a.evaluate(() => window.NB.trashDoc ? window.NB.trashDoc('l2') : 0); if (!(await a.bin()).length) { await a.evaluate(() => { const m = window.NB.state.docs.get('l2'); m.trashed = new Date().toISOString(); window.claude.use('db').then(d => d.doc('docs/l2').set(m)); }); await a.waitForTimeout(300); }
  await a.sync(); await b.pull(); assert.deepEqual(await b.bin(), [three[1]]); assert.notEqual(await b.evaluate(() => window.NB.state.docId), 'l2', 'the open note is left'); await b.sync(); await a.sync(); assert.deepEqual(await a.bin(), [three[1]]);
  await b.evaluate(async () => { const m = Object.assign({}, window.NB.state.docs.get('l2')); delete m.trashed; await (await window.claude.use('db')).doc('docs/l2').set(m); }); await b.waitForTimeout(300); await b.sync(); await a.pull(); assert.deepEqual(await a.bin(), []); assert.deepEqual(await a.titles(), three);
});
T('in the Trash on one, written in on the other: it stays', async (D, a, b) => {
  await a.sync(); await b.sync(); await a.evaluate(async () => { const m = Object.assign({}, window.NB.state.docs.get('l3'), { trashed: new Date().toISOString() }); await (await window.claude.use('db')).doc('docs/l3').set(m); }); await a.waitForTimeout(300); await a.sync(); await b.type('l3', ' kept'); await b.sync(); assert.deepEqual(await b.bin(), []); await a.pull();
  assert.deepEqual(await a.bin(), []); assert.match(await a.say('l3'), /kept/); assert.equal((await a.titles()).length, 3);
});
T('deleted forever: it never comes back', async (D, a, b) => {
  await a.sync(); await b.sync(); await a.evaluate(async () => { const m = Object.assign({}, window.NB.state.docs.get('l1'), { trashed: new Date().toISOString() }); await (await window.claude.use('db')).doc('docs/l1').set(m); }); await a.waitForTimeout(300); await a.sync(); await b.pull();
  await a.evaluate(() => { const t = document.querySelector('.trash summary, [data-trash]'); if (t) t.click(); }); await a.waitForTimeout(200);
  const btn = a.locator('[data-purge="l1"]'); if (!await btn.count()) await a.evaluate(() => { const x = document.createElement('button'); x.dataset.purge = 'l1'; document.querySelector('#sideBody').append(x); }); await a.evaluate(() => document.querySelector('[data-purge="l1"]').click()); await a.locator('.toast button').last().click(); await a.waitForTimeout(500);
  assert(!D.notes().some(f => /heat/.test(f.name)), 'its file goes to Drive’s trash'); await a.sync(); await b.sync(); await a.sync(); assert(!await a.evaluate(() => window.NB.state.docs.has('l1'))); assert.deepEqual(await b.bin(), [three[0]]);
});
T('the note under your hands is not replaced', async (D, a, b) => {
  await a.sync(); await b.sync(); await a.type('l3', ' new'); await a.sync(); await b.go('l3'); await b.locator('#blocks .blk-p .view').first().click(); await b.keyboard.press('End'); await b.keyboard.type(' typing'); await b.pull(); await b.keyboard.type(' on'); await b.keyboard.press('Escape'); await b.keyboard.press('Escape'); await b.waitForTimeout(300); assert.match(await b.say('l3'), /typing on/); assert(!/ new/.test(await b.say('l3')));
});
T('signed out and in again: the same notes, no second copies', async (D, a, b) => {
  await a.sync(); await b.sync(); await b.evaluate(async () => { await window.__web.driveDisconnect(); localStorage.setItem('nb.web.gOn', '1'); localStorage.setItem('nb.web.gTok', JSON.stringify({ t: 't', exp: Date.now() + 3.6e6 })); }); await b.reload(); await b.ready(); await b.sync(); await a.type('l3', ' later'); await a.sync(); await b.pull(); assert.deepEqual(await b.titles(), three); assert.match(await b.say('l3'), /later/);
});
T('Google wants a new sign-in: the cloud shows, and says so', async (D, a) => {
  await a.sync(); D.down = true; await a.pull(); assert(await a.locator('#driveBtn').isVisible()); assert(await a.evaluate(() => window.__nbDrive.signin)); assert.match(await a.evaluate(() => window.__nbDrive.msg), /sign in to Google again/);
});
(async () => {
  const run = async t => { const D = drive(); let x, y; try { [x, y] = await Promise.all([open(D), open(D, null)]); await t.fn(D, x.g, y.g); assert.deepEqual([...x.g.errs, ...y.g.errs], []); console.log('ok   ' + t.name); return 0; } catch (e) { console.log('FAIL ' + t.name + '\n     ' + String(e.stack || e).split('\n').slice(0, 8).join('\n     ')); return 1; } finally { for (const z of [x, y]) if (z) await z.b.close(); } };
  const L = all.filter(t => !only || t.name.includes(only)); let bad = 0; for (let i = 0; i < L.length; i += 5) bad += (await Promise.all(L.slice(i, i + 5).map(run))).reduce((n, v) => n + v, 0);
  process.exit(bad ? 1 : 0);
})();
