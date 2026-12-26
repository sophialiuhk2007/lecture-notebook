/* Saving: every note, block, drawing and setting that is kept, and the copies of them. The database (or the browser's own storage when there is
   none), the "Saved" sign and the storage-is-full banner, versions of a note, Google Drive backup and restore, the whole notebook as one file.
   app.js calls NBSaving(host) once, before anything else is made. All it uses of the notebook is listed first; app.js reaches only what is returned at the end:
     Store   reads, writes and watches notes and blocks      Drive  backups to Google Drive      touchDoc, setSave  "this note changed", the sign
     openVersions, maybeDailyVersion  versions of a note      backupNotebookFile  one file with everything
   Kept in: docs/<note>, docs/<note>/blocks/<block>, docs/<note>/versions. Test: tests/modules.test.js. */
window.NBSaving = function (H) {
'use strict';
const $ = (id) => document.getElementById(id);
// small helpers
const { esc, now, uid, plainData, BLOB, clone, lsGet, lsSet, fmtAgo } = H;
// the open note, undo
const { state, snap, record, undo } = H;
// messages, menus and dialogs
const { toast, openMenu, modal } = H;
// the open note: text as shown, numbering
const { ordered, sortOrder } = H;
// notes and blocks
const { viewHtml, renderAll, openDoc } = H;
// drawing, made later, so read when needed: H.INK_CHUNK, H.chunkSig, H.Ink
// courses, notes and outline, made later, so read when needed: H.hash, H.renderSide, H.fmtDate
// export, made later, so read when needed: H.saveFile
// Claude, made later, so read when needed: H.StudyDB

// like lsSet, but when the browser's storage is full: drop old version snapshots and try again; if it still fails, show the sticky
// "storage is full" banner (and ask before the tab closes). Use it for anything the user typed (notes, chat, PDF marks, readings).
function lsSafeSet(k, v) {
  if (lsSet(k, v)) { if (typeof Store !== 'undefined' && Store.full && k !== 'nb.v1') Store.persist(); return true; }
  if (typeof Store !== 'undefined' && Store.mode === 'local' && Store.trimVersions() && lsSet(k, v)) return true;
  if (typeof Store !== 'undefined') Store.setFull(true); return false;
}

// ---------------------------------------------------------------- storage
const Store = {
  mode: 'memory', db: null, assets: null, local: null, docCbs: [], timers: {}, chains: {}, pending: {}, rv: {}, nx: {}, csig: {}, failed: {}, full: false, mine: new Set(), blockCb: null, _last: null, _stamp: null,
  async init() {
    try {
      if (window.claude && window.claude.use) {
        const [db, assets] = await Promise.all([window.claude.use('db'), window.claude.use('assets').catch(() => null)]);
        this.assets = assets;
        if (db) { this.db = db; this.mode = 'db'; return; }
      }
    } catch (e) {}
    this.mode = lsSet('nb.probe', '1') ? 'local' : 'memory';
    try { this.local = JSON.parse(lsGet('nb.v1') || '{"docs":{}}'); } catch (e) { this.local = { docs: {} }; }
    if (!this.local || typeof this.local.docs !== 'object' || !this.local.docs) this.local = { docs: {} };
    this._stamp = lsGet('nb.v1.s'); this._last = this.sigs(this.local);
    if (this.mode === 'local') window.addEventListener('storage', e => { if (e.key === 'nb.v1' && e.newValue) this.fromOtherTab(e.newValue); });
  },
  // Local mode, several tabs: each tab writes only what IT changed (per note: details, each block, versions) on top of what is
  // stored now, so two tabs never erase each other's edits; other tabs' saves arrive through the 'storage' event.
  // sigs = the JSON of every part as last read from / written to storage; a part whose JSON differs is this tab's change.
  sigs(L) { const out = new Map(); for (const [id, d] of Object.entries(L.docs || {})) if (d) out.set(id, JSON.stringify(d)); return out; },
  diff() { // this tab's changes since the last read/write → { ch: [[docId, part, blockId]…], strs: JSON of every note now }
    const L = this.local.docs, last = this._last || new Map(), ch = [], strs = new Map();
    const J = x => JSON.stringify(x === undefined ? null : x);
    for (const [id, d] of Object.entries(L)) {
      if (!d) continue; const str = JSON.stringify(d); strs.set(id, str); const os = last.get(id);
      if (os === str) continue;
      let o = null; try { o = os ? JSON.parse(os) : null; } catch (e) {}
      if (!o) { ch.push([id, 'meta']); for (const bid of Object.keys(d.blocks || {})) ch.push([id, 'block', bid]); if (d.versions) ch.push([id, 'versions']); continue; }
      if (J(d.meta) !== J(o.meta)) ch.push([id, 'meta']);
      const ob = o.blocks || {}, nb = d.blocks || {};
      for (const bid of Object.keys(nb)) if (J(nb[bid]) !== J(ob[bid])) ch.push([id, 'block', bid]);
      for (const bid of Object.keys(ob)) if (!(bid in nb)) ch.push([id, 'block', bid]);
      if (J(d.versions) !== J(o.versions)) ch.push([id, 'versions']);
    }
    for (const id of last.keys()) if (!L[id]) ch.push([id, 'gone']);
    return { ch, strs };
  },
  applyTo(D, ch) { // copy this tab's changed parts into another copy of the store
    const L = this.local.docs;
    for (const [id, part, bid] of ch) {
      const mine = L[id];
      if (part === 'gone') { delete D.docs[id]; continue; }
      if (!mine) continue;
      const t = D.docs[id] = D.docs[id] || { meta: mine.meta, blocks: {} }; t.blocks = t.blocks || {};
      if (part === 'meta') t.meta = mine.meta;
      else if (part === 'versions') { if (mine.versions) t.versions = mine.versions; else delete t.versions; }
      else if (part === 'block') { if (mine.blocks && mine.blocks[bid]) t.blocks[bid] = mine.blocks[bid]; else delete t.blocks[bid]; }
    }
    return D;
  },
  readDisk() { try { const D = JSON.parse(lsGet('nb.v1') || 'null'); return D && D.docs ? D : null; } catch (e) { return null; } },
  // perf (coalescing): many saves in one go write the store once — persist() queues, flush() writes now (also called before unload)
  persist() { if (this.mode !== 'local') { setSave('ok'); return; } if (this._pq) return; this._pq = true; queueMicrotask(() => this.flush()); },
  flush() { if (!this._pq) return; this._pq = false; this.writeLocal(); },
  writeLocal() {
    if (this.mode !== 'local') { setSave('ok'); return; }
    const { ch, strs } = this.diff();
    if (!ch.length && !this.full) { setSave('ok'); return; }
    let D = this.local, sg = strs;
    if (lsGet('nb.v1.s') !== this._stamp) { const disk = this.readDisk(); if (disk) { D = this.applyTo(disk, ch); sg = null; } } // another tab saved since we last looked
    const only = Object.keys(D).length === 1;
    let txt = sg && only ? '{"docs":{' + [...sg].map(([id, x]) => JSON.stringify(id) + ':' + x).join(',') + '}}' : JSON.stringify(D), ok = lsSet('nb.v1', txt);
    if (!ok && this.trimVersions(D)) { sg = null; txt = JSON.stringify(D); ok = lsSet('nb.v1', txt); }
    if (!ok) { this.setFull(true); return; } // keep the changes in memory (they stay "changed") and try again on the next save
    const reload = D !== this.local; this.local = D; this._last = sg || this.sigs(D);
    this._stamp = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); lsSet('nb.v1.s', this._stamp);
    if (this.full) this.setFull(false); setSave('ok');
    if (reload) this.refresh();
  },
  fromOtherTab(txt) {
    let D; try { D = JSON.parse(txt); } catch (e) { return; } if (!D || !D.docs) return;
    const { ch } = this.diff(); // our changes not written yet stay on top
    this._last = this.sigs(D); this.local = this.applyTo(D, ch); this._stamp = lsGet('nb.v1.s');
    this.refresh(); if (ch.length) setTimeout(() => this.persist(), 0);
  },
  refresh() { // show what other tabs saved: the notes list and the open note's blocks (the block being edited is left alone)
    this.emitDocs();
    const w = this.blockCb; if (w) { const d = this.local.docs[w.docId]; if (d) w.cb(Object.values(d.blocks || {}), { fromCache: false }); }
  },
  // storage full: old version snapshots go first (newest per note kept, then none)
  trimVersions(D) {
    D = D || this.local; let n = 0;
    for (const keep of [1, 0]) { for (const d of Object.values(D.docs || {})) { if (!d || !d.versions) continue; const ids = Object.keys(d.versions).sort(); while (ids.length > keep) { delete d.versions[ids.shift()]; n++; } if (!ids.length) delete d.versions; } if (n) break; }
    if (n && D === this.local) { const txt = JSON.stringify(D); if (lsSet('nb.v1', txt)) { this._last = this.sigs(D); this._stamp = Date.now().toString(36); lsSet('nb.v1.s', this._stamp); } }
    return n > 0;
  },
  setFull(on) {
    this.full = !!on; let el = document.getElementById('fullBanner');
    if (!on) { if (el) el.remove(); return; }
    setSave('warn', 'Not saved — browser storage is full');
    if (el) return;
    el = document.createElement('div'); el.id = 'fullBanner'; el.className = 'fullbanner'; el.setAttribute('role', 'alert');
    el.innerHTML = '<b>Your browser’s storage is full — recent changes are not saved.</b> <span>Keep this tab open, then export your notes (or move old notes and readings to Trash and empty it). Saving resumes by itself once there is room.</span> <button class="btn" data-fb="retry">Try again</button>';
    el.querySelector('[data-fb="retry"]').onclick = () => this.persist();
    document.body.appendChild(el);
  },
  // db mode: a failed write is kept and retried with backoff; "Saved" only once nothing is waiting or failed
  unsaved() { return Object.keys(this.timers).length + Object.keys(this.pending).length + Object.keys(this.failed).length > 0 || this.full; },
  failMsg(e) { return e && e.code === 'quota_exceeded' ? 'Storage is full — not saved' : e && e.code === 'invalid_argument' ? 'A block is too large to save' : e && (e.code === 'not_granted' || e.code === 'permission_denied') ? 'Saving is off — not saved' : 'Offline — not saved yet, retrying…'; },
  watchDocs(cb) {
    if (this.mode === 'db') {
      let settled = false; const t = setTimeout(() => { if (!settled) setSave('warn', 'Can’t reach your notes yet'); }, 10000);
      this.db.collection('docs').onSnapshot(s => { if (!s.metadata.fromCache) { settled = true; clearTimeout(t); } cb(s.docs.map(d => plainData(d)), s.metadata); },
        e => { clearTimeout(t); setSave('warn', 'Saving is off (' + (e && e.code) + ')'); });
    } else { this.docCbs.push(cb); cb(Object.values(this.local.docs).map(d => d.meta), { fromCache: false }); }
  },
  emitDocs() { for (const cb of this.docCbs) cb(Object.values(this.local.docs).map(d => d.meta), { fromCache: false }); },
  watchBlocks(docId, cb) {
    if (this.mode === 'db') {
      // big drawings are stored as the block + extra stroke chunks (docs/<doc>/inkx/<block>-<i>); both lists are watched and merged.
      // Unchanged documents arrive as the same frozen object, and our own saves come back tagged with our rv: neither is copied or compared again.
      const asm = new Map(); let bs = null, xs = null, meta = { fromCache: false, hasPendingWrites: false };
      const emit = () => {
        if (!bs || !xs) return; const chunks = this.chunkMap(xs); const out = [], changed = new Set(), hold = new Set();
        for (const d of bs.docs) {
          const raw = d.data(); if (raw == null) continue; const key = docId + '/' + d.id; const nx = (raw.ink && raw.ink.nx) || 0; const ids = [raw]; let missing = false;
          for (let i = 1; i <= nx; i++) { const c = chunks[d.id] && chunks[d.id][i]; if (!c) { missing = true; break; } ids.push(c); }
          const prev = asm.get(d.id);
          if (missing) { if (prev) out.push(prev.pl); else hold.add(d.id); continue; }
          if (prev && prev.ids.length === ids.length && prev.ids.every((x, i) => x === ids[i])) { out.push(prev.pl); continue; }
          let echo = !!prev; if (echo) ids.forEach((x, i) => { if (prev.ids[i] !== x && x.rv !== this.rv[i ? key + '#' + i : key]) echo = false; });
          if (echo && prev.ids.length === ids.length) { prev.ids = ids; out.push(prev.pl); continue; } // our own save coming back
          const own = !!prev && ids.every((x, i) => x.rv === this.rv[i ? key + '#' + i : key] || (prev.ids[i] === x));
          const pl = this.assemble(ids, key, own); asm.set(d.id, { ids, pl }); out.push(pl); changed.add(d.id);
        }
        cb(out, { fromCache: meta.fromCache, hasPendingWrites: meta.hasPendingWrites, changed, hold });
      };
      const u1 = this.db.collection('docs/' + docId + '/blocks').onSnapshot(s => { bs = s; meta = s.metadata; emit(); }, e => setSave('warn', 'Couldn’t load blocks (' + (e && e.code) + ')'));
      const u2 = this.db.collection('docs/' + docId + '/inkx').onSnapshot(s => { xs = s; emit(); }, () => { xs = { docs: [] }; emit(); });
      return () => { u1(); u2(); };
    }
    const d = this.local.docs[docId]; const w = this.blockCb = { docId, cb }; cb(d ? Object.values(d.blocks) : [], { fromCache: false });
    return () => { if (this.blockCb === w) this.blockCb = null; };
  },
  write(key, fn, tries) {
    setSave('busy'); this.pending[key] = (this.pending[key] || 0) + 1;
    const old = this.failed[key]; if (old) { clearTimeout(old.t); delete this.failed[key]; } // a newer write of the same thing replaces a failed one
    const done = () => { if (!--this.pending[key]) delete this.pending[key]; };
    this.chains[key] = (this.chains[key] || Promise.resolve()).then(fn).finally(done).then(() => setSave('ok'), e => {
      if (this.failed[key] || this.pending[key]) return setSave('warn', this.failMsg(e)); // a newer write is already on its way
      const n = (tries || 0) + 1, rec = { fn, n, e }; this.failed[key] = rec;
      if (!(e && e.code === 'invalid_argument')) rec.t = setTimeout(() => { if (this.failed[key] === rec) { delete this.failed[key]; this.write(key, fn, n); } }, Math.min(60000, 2000 * Math.pow(2, n - 1)));
      setSave('warn', this.failMsg(e));
    });
  },
  retryFailed() { for (const [k, r] of Object.entries(this.failed)) { clearTimeout(r.t); delete this.failed[k]; this.write(k, r.fn, r.n); } },
  saveDoc(meta) {
    const m = clone(meta);
    if (this.mode === 'db') this.write('doc:' + m.id, () => this.db.doc('docs/' + m.id).set(m));
    else { (this.local.docs[m.id] = this.local.docs[m.id] || { meta: m, blocks: {} }).meta = m; this.persist(); this.emitDocs(); }
  },
  saveDocs(list) {
    if (this.mode === 'db') { list.forEach(m => this.saveDoc(m)); return; }
    for (const meta of list) { const m = clone(meta); (this.local.docs[m.id] = this.local.docs[m.id] || { meta: m, blocks: {} }).meta = m; }
    this.persist(); this.emitDocs();
  },
  chunkMap(xs) { const m = {}; for (const d of xs.docs) { const raw = d.data(); if (!raw) continue; const j = d.id.lastIndexOf('-'); const bid = raw.b || d.id.slice(0, j), i = raw.i || +d.id.slice(j + 1); (m[bid] = m[bid] || {})[i] = raw; } return m; },
  // block document + its stroke chunks → one plain block (and remember what is stored, so the next save only writes what changed)
  assemble(ids, key, own) {
    const pl = this.joined(ids, true), nx = ids.length - 1; this.nx[key] = nx;
    if (pl.ink) { const s0 = own && this.csig[key] ? this.csig[key][0] : undefined; const sig = this.csig[key] = [s0]; for (let i = 1; i <= nx; i++) sig[i] = ids[i].strokes || []; }
    return pl;
  },
  // one plain block from its stored parts; the strokes are copied one by one and share their text (a big drawing is never written out as JSON)
  joined(ids, mark) {
    const raw = ids[0]; if (!raw.ink || !Array.isArray(raw.ink.strokes)) return JSON.parse(JSON.stringify(raw));
    const { ink, ...rest } = raw, { strokes, nx, ...ir } = ink, pl = JSON.parse(JSON.stringify(rest)), out = []; pl.ink = JSON.parse(JSON.stringify(ir));
    for (let i = 0; i < ids.length; i++) for (const s of (i ? ids[i].strokes : strokes) || []) { const c = Object.assign({}, s); if (c.p) c.p = c.p.slice(); if (mark) c._c = i; out.push(c); }
    pl.ink.strokes = out; return pl;
  },
  // is this chunk what is stored? sig: the stored strokes (as read), or the signature of what was last written
  sameChunk(sig, part) {
    if (!Array.isArray(sig)) return sig !== undefined && sig === H.chunkSig(part); if (sig.length !== part.length) return false;
    for (let i = 0; i < part.length; i++) { const a = sig[i], b = part[i]; if (a.z !== b.z || a.c !== b.c || a.w !== b.w || a.t !== b.t || a.q !== b.q || a.p || b.p) return false; } return true;
  },
  stored(b) { const l = b.comments, on = c => c.text || c.ask || c.lost || (c.replies || []).length || !H.freshCmts.has(c.id); return l && !l.every(on) ? Object.assign({}, b, { comments: l.filter(on) }) : b; }, // without a comment that has just been started
  saveBlock(docId, b, delay) {
    const key = docId + '/' + b.id;
    clearTimeout(this.timers[key]);
    const go = () => {
      delete this.timers[key];
      if (delay && state.inkActive) { this.timers[key] = setTimeout(go, 400); return; } // never save in the middle of a stroke
      if (this.mode === 'db') { // a very big drawing is gone through in slices, so the pen never waits; not when leaving the note
        if (!this.leaving && b.ink && (b.ink.strokes || []).length > 5000 && docId === state.docId && state.blocks.get(b.id) === b) { const w = this.saveSteps(docId, b, key), S = b.ink.strokes, n = S.length;
          const step = () => { if (state.inkActive || b.ink.strokes !== S || S.length !== n) { this.timers[key] = setTimeout(go, 400); return; } const t = performance.now(); let r; do r = w.next(); while (!r.done && performance.now() - t < 5); if (r.done) { delete this.timers[key]; touchDoc(docId); } else this.timers[key] = setTimeout(step, 0); };
          this.timers[key] = setTimeout(step, 0); return; }
        this.saveDb(docId, b, key); touchDoc(docId); return; }
      const body = clone(this.stored(b)); const d = this.local.docs[docId]; if (d) { d.blocks[b.id] = body; this.persist(); }
      touchDoc(docId);
    };
    if (delay) { setSave('busy'); this.timers[key] = setTimeout(go, delay); } else go();
  },
  saveDb(docId, b, key) { for (const _ of this.saveSteps(docId, b, key)); },
  // A drawing with many strokes is split into chunks of about INK_CHUNK strokes; a save writes only the chunks that changed. A stroke stays in
  // its chunk (_c), so rubbing one out rewrites that chunk and not all the later ones. Yields between chunks; nothing is marked saved until the end.
  *saveSteps(docId, b, key) {
    b = this.stored(b);
    const S = (b.ink && b.ink.strokes) || []; const old = this.nx[key] || 0, sig = this.csig[key] || (this.csig[key] = []), writes = [], parts = [[]], due = [];
    if (S.length <= H.INK_CHUNK) { parts[0] = S; for (const s of S) if (s._c) s._c = 0; }
    else { let c = 0, n = 0, size = 0; // strokes in chunk c so far, and their text; a stored record holds at most 256 KB
      for (const s of S) { const len = (s.z ? s.z.length : 6 * (s.p || []).length) + 60; let to = s._c > c ? s._c : c;
        if (to === c && n && (s._c === c ? n >= 2 * H.INK_CHUNK || size + len > 200000 : n >= H.INK_CHUNK || size + len > 120000)) to = c + 1;
        while (c < to) { c++; parts[c] = []; n = size = 0; if ((c & 7) === 0) yield; }
        parts[c].push(s); s._c = c; n++; size += len; } }
    const nx = parts.length - 1;
    for (let i = 1; i <= nx; i++) { if (i > old || !this.sameChunk(sig[i], parts[i])) due.push(i); if ((i & 7) === 0) yield; }
    // from here to the end in one go: what is marked as saved is what is written
    for (const i of due) {
      const part = parts[i]; sig[i] = H.chunkSig(part);
      const ck = key + '#' + i, body = { b: b.id, i, strokes: clone(part) }; body.rv = this.rv[ck] = uid('r');
      const path = 'docs/' + docId + '/inkx/' + b.id + '-' + i; writes.push(() => this.db.doc(path).set(body));
    }
    for (let i = nx + 1; i <= old; i++) { sig[i] = undefined; const path = 'docs/' + docId + '/inkx/' + b.id + '-' + i; writes.push(() => this.db.doc(path).delete()); }
    this.nx[key] = nx;
    let body;
    if (b.ink && nx) { const { ink, ...rest } = b; body = clone(rest); const { strokes, ...ir } = ink; body.ink = Object.assign(clone(ir), { strokes: clone(parts[0]), nx }); }
    else { body = clone(b); if (body.ink) delete body.ink.nx; }
    delete body.rv; const hs = b.ink ? H.chunkSig(parts[0]) + '|' + nx + '|' + JSON.stringify(Object.assign({}, body, { ink: Object.assign({}, body.ink, { strokes: 0 }) })) : null;
    if (!hs || sig[0] !== hs) { sig[0] = hs; body.rv = this.rv[key] = uid('r'); this.mine.add(body.rv); if (this.mine.size > 400) this.mine.delete(this.mine.values().next().value); writes.unshift(() => this.db.doc('docs/' + docId + '/blocks/' + b.id).set(body)); }
    if (!writes.length) { setSave('ok'); return; }
    // chunks first, then the block (which says how many chunks there are); all in this block's save queue
    if (writes.length > 1) { const head = writes.shift(); writes.push(head); }
    this.write(key, async () => { try { for (const w of writes) await w(); } catch (e) { this.csig[key] = []; throw e; } });
  },
  deleteBlock(docId, id) {
    const key = docId + '/' + id; clearTimeout(this.timers[key]); delete this.timers[key];
    if (this.mode === 'db') { const nx = this.nx[key] || 0; delete this.nx[key]; delete this.csig[key]; this.write(key, async () => { await this.db.doc('docs/' + docId + '/blocks/' + id).delete(); for (let i = 1; i <= nx; i++) await this.db.doc('docs/' + docId + '/inkx/' + id + '-' + i).delete().catch(() => {}); }); }
    else { const d = this.local.docs[docId]; if (d) { delete d.blocks[id]; this.persist(); } }
  },
  async blocksOf(docId) {
    if (this.mode === 'db') { const [s, x] = await Promise.all([this.db.collection('docs/' + docId + '/blocks').get(), this.db.collection('docs/' + docId + '/inkx').get().catch(() => ({ docs: [] }))]); const cm = this.chunkMap(x); const out = [];
      for (const d of s.docs) { const raw = d.data(); if (!raw) continue; const nx = (raw.ink && raw.ink.nx) || 0; const ids = [raw]; for (let i = 1; i <= nx; i++) ids.push((cm[d.id] && cm[d.id][i]) || { strokes: [] }); out.push(this.joined(ids)); } return out; }
    const d = this.local.docs[docId]; return d ? Object.values(d.blocks).map(clone) : [];
  },
  async purgeDoc(id) {
    const k = 'doc:' + id, f = this.failed[k]; if (f) { clearTimeout(f.t); delete this.failed[k]; } // a save still on its way would bring the note back
    if (this.chains[k]) await this.chains[k].catch(() => {});
    const blocks = await this.blocksOf(id).catch(() => []);
    if (this.mode === 'db') {
      for (const b of blocks) await this.db.doc('docs/' + id + '/blocks/' + b.id).delete().catch(() => {});
      try { const x = await this.db.collection('docs/' + id + '/inkx').get(); for (const d of x.docs) await this.db.doc('docs/' + id + '/inkx/' + d.id).delete().catch(() => {}); } catch (e) {}
      try { const v = await this.db.collection('docs/' + id + '/versions').get(); for (const d of v.docs) await this.db.doc('docs/' + id + '/versions/' + d.id).delete().catch(() => {}); } catch (e) {}
      try { const v = await this.db.collection('docs/' + id + '/study').get(); for (const d of v.docs) await this.db.doc('docs/' + id + '/study/' + d.id).delete().catch(() => {}); } catch (e) {}
      await this.db.doc('docs/' + id).delete();
    } else { delete this.local.docs[id]; this.persist(); this.emitDocs(); }
  },
  async saveVersion(docId, label, blocks) {
    const v = { id: uid('v'), created: now(), label, blocks: blocks.map(b => { const c = clone(b); if (c.img) { delete c.img.origData; } return c; }) };
    if (JSON.stringify(v).length > 250000) v.blocks = v.blocks.map(b => { if (b.img) delete b.img.data; return b; });
    if (this.mode === 'db') { await this.db.doc('docs/' + docId + '/versions/' + v.id).set(v); }
    else { const d = this.local.docs[docId]; if (d) { d.versions = d.versions || {}; d.versions[v.id] = v; const ids = Object.keys(d.versions).sort(); while (ids.length > 8) delete d.versions[ids.shift()]; this.persist(); } }
    return v;
  },
  async versions(docId) {
    if (this.mode === 'db') { const s = await this.db.collection('docs/' + docId + '/versions').get(); return s.docs.map(d => plainData(d)).sort((a, b) => b.created.localeCompare(a.created)); }
    const d = this.local.docs[docId]; return Object.values((d && d.versions) || {}).sort((a, b) => b.created.localeCompare(a.created));
  },
  flushAll() { this.leaving = true; try { this.flushNow(); } finally { this.leaving = false; } },
  flushNow() { for (const k of Object.keys(this.timers)) { clearTimeout(this.timers[k]); delete this.timers[k]; const [d, b] = k.split('/'); const blk = state.blocks.get(b); if (blk && d === state.docId) this.saveBlock(d, blk, 0); } }
};
const touchT = Store.touched = {}; // one for each note: writing in a second note must not drop the first one's
function touchDoc(docId) { if (state.noTouch || Store.quiet) return; /* review/study state is not an edit: the note keeps its place in Recent */ clearTimeout(touchT[docId]); touchT[docId] = setTimeout(() => { delete touchT[docId]; const m = state.docs.get(docId); if (m) { m.updated = now(); Store.saveDoc(m); } }, 4000); }
function setSave(kind, msg) {
  const el = $('saveState');
  if (kind === 'busy') { el.className = 'savest'; el.textContent = 'Saving…'; return; }
  setTimeout(() => { if (!el.onclick) el.title = el.textContent; }, 0);
  if (kind === 'ok' && typeof Store !== 'undefined') {
    const f = Object.values(Store.failed)[0];
    if (Store.full) { kind = 'warn'; msg = 'Not saved: browser storage is full'; }
    else if (f) { kind = 'warn'; msg = Store.failMsg(f.e); }
    else if (Object.keys(Store.pending).length) { el.className = 'savest'; el.textContent = 'Saving…'; return; }
  }
  if (kind === 'warn' && (Store.full || Object.keys(Store.failed).length)) { el.onclick = () => { Store.retryFailed(); if (Store.full) Store.persist(); }; el.style.cursor = 'pointer'; el.title = 'Click to try saving again'; } else { el.onclick = null; el.style.cursor = ''; }
  if (kind === 'ok') { el.className = 'savest'; el.textContent = Store.mode === 'db' || Store.mode === 'local' ? 'Saved' : 'Not saved'; if (Store.mode === 'local') setTimeout(() => { if (el.textContent === 'Saved') el.title = 'Saved in this browser'; }, 1); return; }
  el.className = 'savest warn'; el.textContent = msg || 'Not saved';
}
// notes being deleted forever stay out of the list until it's done: the deletion removes the note's blocks first and its entry last,
// and any save meanwhile redraws the list from storage (user, Nov 14: "empty trash, and then quickly the trash will be filled by
// some lecture"). One cut short (the tab closed) is finished at the next start.
const PURGING = new Set((() => { try { return JSON.parse(lsGet('nb.purging') || '[]'); } catch (e) { return []; } })());
function savePurging() { lsSet('nb.purging', JSON.stringify([...PURGING])); }

// ---------------------------------------------------------------- Google Drive backup & restore (through the viewer's Google Drive connector)
const DRIVE = 'Google Drive';
const DRIVE_FOLDER = 'Lecture Notebook backups';
const Drive = {
  mcp: null, fileArgs: false, cfg: null, dirty: new Set(), timer: null, firstDirty: 0, busy: false, status: 'off', msg: '', lastAt: null,
  /* Sync (the website and the app; the claude.ai notebook only backs up): every note has one file in the Drive folder, replaced when the note changes.
     pullLinked brings in what other devices changed, then pullNew the notes they made. A note in the Trash is sent with its mark, so it goes to the
     Trash everywhere; deleted forever, its file goes to Drive's trash and it never comes back here (cfg.gone). Changed on both sides: both are kept. */
  twoWay() { return !!window.__web; },
  async init() {
    try { this.mcp = window.claude && window.claude.use ? await window.claude.use('mcp') : null; } catch (e) { this.mcp = null; }
    await this.loadCfg();
    if (this.mcp) { try { const l = await this.mcp.listTools(); this.fileArgs = !!(l && l.fileArgs); } catch (e) {} }
    this.status = !this.mcp ? 'unavailable' : this.cfg.auto ? 'on' : 'off';
    this.lastAt = this.cfg.lastAt || null; this.render();
    if (this.mcp) { setTimeout(() => { if (this.cfg.auto) this.syncAll(false); }, 15000); setInterval(() => { if (this.cfg.auto && document.visibilityState === 'visible') this.syncAll(false); }, 15 * 60000);
      if (this.twoWay()) setInterval(() => { if (this.cfg.auto && document.visibilityState === 'visible') this.pullLinked(false); }, 2 * 60000); }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && this.cfg.auto && this.dirty.size) this.flush(); if (document.visibilityState === 'visible' && this.cfg.auto && this.mcp && this.twoWay() && Date.now() - (this._pulledAt || 0) > 30000) this.pullLinked(false); });
  },
  async loadCfg() {
    let c = null;
    try { if (Store.mode === 'db') { const s = await Store.db.doc('settings/drive').get(); c = s.exists ? plainData(s) : null; } else c = JSON.parse(lsGet('nb.drive') || 'null'); } catch (e) {}
    this.cfg = Object.assign({ auto: false, folderId: null, imgFolderId: null, folderUrl: null, files: {}, images: {}, gone: {}, skip: {}, lastAt: null }, c || {});
  },
  // another tab may have synced since: read it again, unless something here is still being written
  async freshCfg() {
    await Promise.race([this._cfgW, new Promise(r => setTimeout(r, 2000))]); if (this._cfgN) return; const old = this.cfg, n = this._cfgT; await this.loadCfg(); if (this._cfgT !== n) this.cfg = old;
  },
  saveCfg() {
    const c = JSON.parse(JSON.stringify(this.cfg)); this._cfgT = (this._cfgT || 0) + 1;
    try { if (Store.mode === 'db') { this._cfgN = (this._cfgN || 0) + 1; const done = () => { this._cfgN--; }; this._cfgW = (Store.write('settings/drive', () => Store.db.doc('settings/drive').set(c)), Store.chains['settings/drive']).then(done, done); } else lsSet('nb.drive', JSON.stringify(c)); } catch (e) {}
  },
  mark(docId) {
    if (!docId || !this.cfg || !this.cfg.auto || !this.mcp) return;
    this.dirty.add(docId); if (!this.firstDirty) this.firstDirty = Date.now();
    clearTimeout(this.timer);
    const wait = Math.max(5000, Math.min(120000, 600000 - (Date.now() - this.firstDirty))); // 2 min after you stop, at least every 10 min
    this.timer = setTimeout(() => this.flush(), wait);
    if (this.status === 'ok') { this.status = 'pending'; this.render(); }
  },
  async flush() {
    clearTimeout(this.timer); if (this.busy) { this.timer = setTimeout(() => this.flush(), 15000); return; }
    const ids = [...this.dirty]; this.dirty.clear(); this.firstDirty = 0;
    for (const id of ids) { const ok = await this.backupDoc(id, false); if (ok === false) { this.dirty.add(id); break; } }
  },
  errText(e) {
    if (e && e.webMsg) return e.webMsg;
    const c = e && e.code;
    if (c === 'needs_reauth') return 'Google Drive needs reconnecting — claude.ai Settings → Connectors.';
    if (c === 'server_not_connected' || c === 'server_not_found') return 'Google Drive isn’t connected — add it in claude.ai Settings → Connectors.';
    if (c === 'selection_required') return 'Choose which Google Drive account this page should use (claude.ai asks once).';
    if (c === 'not_in_manifest' || c === 'not_granted') return 'Google Drive isn’t allowed for this page — turn it on in the page’s Permissions menu.';
    if (c === 'approval_required' || c === 'consent_required') return 'Google Drive needs your OK — click “Back up now”.';
    if (c === 'blocked_by_policy') return 'Your organization blocks this Google Drive action.';
    if (c === 'server_unavailable' || c === 'rate_limited') return 'Google Drive didn’t answer in time — your notes are safe here; it will try again shortly.';
    if (c === 'upstream_error' && e.retryable) return 'Google Drive is waiting for your OK in claude.ai — it will try again in a moment.';
    if (c === 'cancelled') return 'The backup was interrupted — it will try again.';
    if (c === 'tool_error') return 'Google Drive refused: ' + String((e && e.message) || '').slice(0, 140);
    if (c === 'too_big') return 'This note is too large to back up in one file.';
    return 'Couldn’t reach Google Drive' + (c ? ' (' + c + (e && e.message ? ': ' + String(e.message).slice(0, 80) : '') + ')' : '') + ' — your notes are still saved here; it will try again.';
  },
  async call(tool, input) { const r = await this.mcp.callTool(DRIVE, tool, input, { cache: false }); return r && r.payload !== undefined ? r.payload : r; },
  idOf(p) { if (!p) return null; if (typeof p === 'string') { try { p = JSON.parse(p); } catch (e) { const m = p.match(/"id"\s*:\s*"([^"]+)"/); return m ? m[1] : null; } } return p.id || (p.file && p.file.id) || (p.files && p.files[0] && p.files[0].id) || null; },
  async ensureFolder() {
    if (this.cfg.folderId) return this.cfg.folderId;
    const q = "title = '" + DRIVE_FOLDER + "' and mimeType = 'application/vnd.google-apps.folder' and trashed = false";
    const r = await this.call('search_files', { query: q, pageSize: 5, excludeContentSnippets: true });
    let f = r && r.files && r.files[0];
    if (!f) f = await this.call('create_file', { title: DRIVE_FOLDER, contentMimeType: 'application/vnd.google-apps.folder', mimeType: 'application/vnd.google-apps.folder' }).catch(async () => await this.call('create_file', { title: DRIVE_FOLDER, contentMimeType: 'application/vnd.google-apps.folder' }));
    const id = this.idOf(f); if (!id) throw { code: 'tool_error', message: 'no folder id' };
    this.cfg.folderId = id; this.cfg.folderUrl = (f && f.viewUrl) || ('https://drive.google.com/drive/folders/' + id); this.saveCfg(); return id;
  },
  async ensureImgFolder() {
    if (this.cfg.imgFolderId) return this.cfg.imgFolderId;
    const parent = await this.ensureFolder();
    const r = await this.call('search_files', { query: "title = 'images' and parentId = '" + parent + "' and trashed = false", pageSize: 3, excludeContentSnippets: true });
    let f = r && r.files && r.files[0];
    if (!f) f = await this.call('create_file', { title: 'images', parentId: parent, contentMimeType: 'application/vnd.google-apps.folder', mimeType: 'application/vnd.google-apps.folder' });
    const id = this.idOf(f); if (!id) throw { code: 'tool_error', message: 'no images folder id' };
    this.cfg.imgFolderId = id; this.saveCfg(); return id;
  },
  async b64(blob) { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000)); return btoa(s); },
  async upload(title, parentId, blob, type, name) {
    const base = { title, parentId, contentMimeType: type, disableConversionToGoogleType: true };
    if (blob.size < 700000) return this.call('create_file', Object.assign(base, type === 'application/json' ? { textContent: await blob.text() } : { base64Content: await this.b64(blob) }));
    // big notes (long handwritten pages, slide decks): gzip the JSON and send it inline — the file-staging route doesn't accept JSON
    if (type === 'application/json' && typeof CompressionStream === 'function') {
      const gz = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob();
      if (gz.size < 700000) return this.call('create_file', Object.assign(base, { contentMimeType: 'application/gzip', base64Content: await this.b64(gz) }));
      throw { code: 'too_big' };
    }
    // big pictures (full-page scans, slide renders): re-encode as a smaller JPEG and send inline — the file-staging route refuses image types
    if (/^image\//.test(type)) {
      try {
        const bmp = await createImageBitmap(blob);
        for (const [maxSide, q] of [[2400, 0.85], [2000, 0.8], [1600, 0.75], [1200, 0.7]]) {
          const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)); const cv = document.createElement('canvas');
          cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
          const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
          const jpg = await new Promise(r => cv.toBlob(r, 'image/jpeg', q)); cv.width = 0;
          if (jpg && jpg.size < 700000) return this.call('create_file', Object.assign(base, { title: title.replace(/\.png$/i, '.jpg'), contentMimeType: 'image/jpeg', base64Content: await this.b64(jpg) }));
        }
      } catch (e) { if (e && e.code) throw e; }
    }
    throw { code: 'too_big' };
  },
  // what a note says (title, course, blocks) — not when it was saved: "changed here since the last sync?"
  // (the Recall sheet only counts once there is one, so notes synced before it existed don't look changed)
  csig(m, blocks, st) { return H.hash(JSON.stringify({ x: (m && m.trashed) ? 1 : undefined, r: (st && st.recall) || undefined, t: (m && m.title) || '', c: (m && m.course) || '', b: (blocks || []).filter(b => b && !(b.type === 'p' && !String(b.text || '').trim() && !(b.comments || []).length)).map(b => { const x = clone(b); delete x.updated; delete x.rv; return x; }) })); },
  async localBlocks(id) { return id === state.docId ? ordered().map(clone) : (await Store.blocksOf(id)).map(clone); },
  // the study data a backup carries: the Recall sheet, and what it grew from (not the visuals' versions, which can be megabytes)
  async localStudy(id) { const o = {}; for (const k of ['recall', 'spine', 'explain']) { const v = await H.StudyDB.get(id, k); if (v) o[k] = v; } return Object.keys(o).length ? o : null; },
  newestFor(files, id) { const tag = '[' + id.slice(-6) + '].notebook.json'; return files.filter(f => String(f.title || '').endsWith(tag)).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''))[0] || null; },
  // a linked note whose Drive copy was replaced by another browser: bring that version here
  async pullOne(id, f) {
    const x = this.cfg.files[id], m = state.docs.get(id); if (!x || !m) return null;
    const local = await this.localBlocks(id), st = await this.localStudy(id);
    const changedHere = x.csig ? this.csig(m, local, st) !== x.csig : (m.updated && x.at && new Date(m.updated).getTime() > new Date(x.at).getTime() + 5000);
    const j = await this.fetchBackup(f.id);
    if (j.meta && j.meta.id !== id) return null;
    if (!changedHere || (m.trashed && !(j.meta && j.meta.trashed))) { await this.importBackup(j, 'replace', f.id, null, true); return 'updated'; } // (in the Trash here but still written in elsewhere: it comes back)
    if (j.meta.trashed && !m.trashed) { this.cfg.files[id] = Object.assign({}, x, { fileId: f.id, csig: this.csig(j.meta, j.blocks, j.study), up: 1, at: now() }); this.saveCfg(); this.mark(id); return 'keep'; } // in the Trash there but still written in here: it stays, and goes up
    if (this.csig(j.meta, j.blocks, j.study) === this.csig(m, local, st)) { this.cfg.files[id] = Object.assign({}, x, { fileId: f.id, csig: this.csig(m, local, st), at: now() }); this.saveCfg(); return 'same'; }
    if (this.csig(j.meta, j.blocks) === this.csig(m, local)) { // only the Recall sheets differ: join them card by card, no second copy of the note
      await this.importStudy(id, j.study); this.cfg.files[id] = Object.assign({}, x, { fileId: f.id, csig: this.csig(j.meta, j.blocks, j.study), at: now() }); this.saveCfg(); return 'joined'; }
    // changed in both places: this note stays (and stays linked); the other version comes in as its own note
    await this.importBackup(j, 'copy', null, ' (other version)');
    this.cfg.files[id] = Object.assign({}, this.cfg.files[id], { fileId: f.id, up: 1 }); this.saveCfg(); this.mark(id); // up: still to be sent
    return 'both';
  },
  async pullLinked(manual) {
    if (!this.mcp || this.pulling) return; this.pulling = true; this._pulledAt = Date.now();
    let up = 0, both = 0, fresh = 0;
    try {
      if (!this.syncing) await this.freshCfg();
      const files = this._list || await this.folderFiles();
      for (const id of Object.keys(this.cfg.files)) {
        const d = state.docs.get(id); if (!d || (id === state.docId && (state.editing || document.activeElement === $('dtitle')))) continue; // (never under your hands: the next round)
        const f = this.newestFor(files, id); if (!f || f.id === this.cfg.files[id].fileId) continue;
        const r = await this.pullOne(id, f); if (r === 'updated' || r === 'joined') up++; else if (r === 'both') both++;
      }
      fresh = await this.pullNew(files); up += fresh;
      if (up || both) toast((up ? up + ' note' + (up > 1 ? 's' : '') + ' synced' : '') + (up && both ? ' · ' : '') + (both ? both + ' changed in two places: both versions kept' : ''));
      if (this.signin) { this.signin = false; this.status = 'ok'; this.msg = ''; this.render(); }
    } catch (e) { if (manual) toast(this.errText(e)); if (e && e.code === 'approval_required') { this.signin = true; this.status = 'error'; this.msg = this.errText(e); this.render(); } }
    finally { this.pulling = false; }
    return { up, both };
  },
  // notes made on another device: in the folder, never seen here
  async pullNew(files) {
    if (!this.twoWay()) return 0;
    const tail = id => id.slice(-6), known = new Set([...state.docs.keys(), ...Object.keys(this.cfg.files), ...Object.keys(this.cfg.gone)].map(tail)); let n = 0; // (linked but not here any more: deleted here)
    for (const f of [...files].sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''))) {
      const t = (String(f.title || '').match(/\[([\w-]{1,6})\]\.notebook\.json$/) || [])[1]; if (!t || known.has(t)) continue; known.add(t); if (this.cfg.skip[f.id]) continue;
      let j; try { j = await this.fetchBackup(f.id); } catch (e) { if (e && e.code && e.code !== 'tool_error') throw e; continue; } // (a file that can't be read holds up nothing)
      const m = j.meta; if (m.trashed || m.example || m.folder || (m.starter && m.updated === m.created)) { this.cfg.skip[f.id] = 1; this.saveCfg(); continue; }
      j.meta = Object.assign({}, m); delete j.meta.starter;
      await this.importBackup(j, 'add', f.id, null, true); n++;
    }
    return n;
  },
  // deleted forever here
  forget(id) {
    if (!this.cfg || !this.twoWay()) return; const x = this.cfg.files[id]; this.cfg.gone[id] = 1; delete this.cfg.files[id]; this.saveCfg();
    if (x && x.fileId && this.cfg.auto && this.mcp) this.call('trash_file', { fileId: x.fileId }).catch(() => {});
  },
  // one backup at a time, so an automatic and a manual backup never both upload the same note
  q: Promise.resolve(),
  backupDoc(docId, manual, _a, quiet) { const run = () => this._backupDoc(docId, manual, 0, quiet); const p = this.q.then(run, run); this.q = p.catch(() => {}); return p; },
  async _backupDoc(docId, manual, attempt, quiet) {
    const m = state.docs.get(docId); if (!m || !this.mcp || (m.trashed && this.twoWay() && !this.cfg.files[docId])) return null;
    this.busy = true; this.status = 'busy'; this.render();
    try {
      const blocks = docId === state.docId ? ordered().map(clone) : (await Store.blocksOf(docId)).map(clone);
      const body = { format: 'lecture-notebook', v: 1, meta: clone(m), blocks }; const st = await this.localStudy(docId); if (st) body.study = st;
      const sig = H.hash(JSON.stringify(body));
      let prev = this.cfg.files[docId]; const csig = this.csig(m, blocks, st);
      if (!manual && prev && (prev.sig === sig || prev.csig === csig)) { this.status = 'ok'; return true; }
      await this.ensureFolder();
      if (prev && this.twoWay()) { // another browser replaced this note's Drive copy since we last synced: bring that in first
        const nf = this.newestFor(this._list || await this.folderFiles(), docId);
        if (nf && nf.id === prev.fileId && prev.csig === csig) { this.status = 'ok'; return true; } // Drive already has exactly this
        if (nf && nf.id !== prev.fileId) { const r = await this.pullOne(docId, nf); prev = this.cfg.files[docId]; if (r === 'updated' || r === 'same') { this.status = 'ok'; return true; } }
        if (!manual && prev && prev.csig === this.csig(state.docs.get(docId), await this.localBlocks(docId), await this.localStudy(docId))) { this.status = 'ok'; return true; }
      }
      if (!prev && this.twoWay()) { // first backup of this note from this browser: don't replace another browser's copy of it
        const base0 = this.baseOf(m), t0 = base0 + ' [' + docId.slice(-6) + '].notebook.json';
        const there = (this._list || await this.folderFiles()).some(x => x.title === t0 || x.title === base0 + '.notebook.json');
        if (there) { this.status = this.cfg.auto ? 'ok' : 'off'; return null; }
      }
      // images (each uploaded once)
      const imgs = {};
      for (const b of blocks) {
        const ids = [b.img && b.img.asset, b.img && b.img.orig, b.ink && b.ink.img, ...((b.ink && b.ink.shapes) || []).map(s => s.img)].filter(id => id && !/^data:/.test(id)); if (!ids.length) continue;
        for (const id of ids) {
          if (this.cfg.images[id]) { imgs[id] = this.cfg.images[id]; continue; }
          try { const blob = await (await fetch(BLOB(id))).blob(); if (!blob.size) continue; const fid = this.idOf(await this.upload(id + (blob.type === 'image/jpeg' ? '.jpg' : '.png'), await this.ensureImgFolder(), blob, blob.type || 'image/png', 'image' + (blob.type === 'image/jpeg' ? '.jpg' : '.png'))); if (fid) { this.cfg.images[id] = imgs[id] = fid; this.saveCfg(); } } catch (e) { if (e && /^(needs_reauth|server_not_connected|server_not_found|selection_required|not_in_manifest|not_granted|blocked_by_policy|approval_required|consent_required|rate_limited|server_unavailable)$/.test(e.code || '')) throw e; } // one picture that won't upload never blocks the note
        }
      }
      body.images = imgs; body.savedAt = now();
      const base = this.baseOf(m);
      const title = base + ' [' + docId.slice(-6) + '].notebook.json';
      const f = await this.upload(title, this.cfg.folderId, new Blob([JSON.stringify(body)], { type: 'application/json' }), 'application/json', 'notes.json');
      let fid = this.idOf(f);
      // older copies of this note (and any duplicates) go to Drive’s trash, which keeps them 30 days
      let olds = [];
      try { olds = (this._list || await this.folderFiles()).filter(x => x.title === title || x.title === base + '.notebook.json').sort((a, b) => (b.createdTime || b.modifiedTime || '').localeCompare(a.createdTime || a.modifiedTime || '')); } catch (e) {}
      if (!fid && olds.length && olds[0].title === title) fid = olds[0].id;
      if (!fid) throw { code: 'tool_error', message: 'Drive didn’t return the new file' };
      for (const o of olds) if (o.id !== fid) { try { await this.call('trash_file', { fileId: o.id }); } catch (e) {} }
      if (prev && prev.fileId && prev.fileId !== fid && !olds.some(o => o.id === prev.fileId)) { try { await this.call('trash_file', { fileId: prev.fileId }); } catch (e) {} }
      if (this._list) { this._list = this._list.filter(x => !olds.some(o => o.id === x.id && o.id !== fid)); if (!this._list.some(x => x.id === fid)) this._list.push({ id: fid, title, modifiedTime: now() }); }
      this.cfg.files[docId] = { fileId: fid, sig, csig, at: now(), tr: m.trashed ? 1 : undefined }; this.cfg.lastAt = now(); this.lastAt = this.cfg.lastAt; this.saveCfg();
      this.status = 'ok'; this.msg = '';
      return true;
    } catch (e) {
      if (e && e.retryable && !attempt) { await new Promise(r => setTimeout(r, Math.min(20000, Math.max(1500, e.retryAfterMs || 0)) + Math.random() * 1000)); this.busy = false; return await this._backupDoc(docId, manual, 1, quiet); }
      this.status = 'error'; this.msg = this.errText(e); this.lastErr = e;
      if (e && e.retryable) { this.dirty.add(docId); clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), Math.max(30000, e.retryAfterMs || 0)); }
      if (manual && !quiet) toast(this.msg);
      return false;
    } finally { this.busy = false; this.render(); }
  },
  // every file in the backup folder (listing by folder works reliably; Drive's title search does not)
  async folderFiles() {
    const folder = await this.ensureFolder(); const out = []; let tok = null;
    for (let i = 0; i < 10; i++) { const r = await this.call('search_files', Object.assign({ query: "parentId = '" + folder + "' and trashed = false", pageSize: 100, excludeContentSnippets: true }, tok ? { pageToken: tok } : {})); for (const f of (r && r.files) || []) if (/\.notebook\.json$/.test(f.title || '')) out.push(f); tok = r && (r.nextPageToken || r.next_page_token); if (!tok) break; }
    return out;
  },
  baseOf(m) { return ((m.course ? m.course + ' — ' : '') + (m.title || 'Untitled')).replace(/[\\/:*?"<>|\n']+/g, ' ').slice(0, 110) + (m.kind === 'ink' ? ' (handwritten)' : ''); },
  // compare every note with what is in Drive: back up anything missing or newer, and clear out duplicate copies
  async syncAll(manual) {
    if (!this.mcp || this.syncing) { if (manual && this.syncing) toast('A backup is already running — ' + (this.progress || '')); return; }
    this.syncing = true; this.failed = []; this.progress = '';
    const FATAL = new Set(['needs_reauth', 'server_not_connected', 'server_not_found', 'selection_required', 'not_in_manifest', 'not_granted', 'blocked_by_policy', 'approval_required', 'consent_required']);
    try {
      if (this.twoWay()) await this.freshCfg();
      let files; try { files = await this.folderFiles(); this.signin = false; } catch (e) { this.signin = !!e && e.code === 'approval_required'; this.status = 'error'; this.msg = this.errText(e); this.render(); if (manual) toast(this.msg); return; }
      this._list = files;
      if (this.twoWay()) { try { await this.pullLinked(false); } catch (e) {} } // changes made elsewhere come in before anything goes up
      const docs = [...state.docs.values()].filter(d => !d.trashed && !d.example && !d.folder && !(this.twoWay() && d.starter && d.updated === d.created));
      const todo = []; this.foreign = [];
      for (const d of docs) {
        const title = this.baseOf(d) + ' [' + d.id.slice(-6) + '].notebook.json', old = this.baseOf(d) + '.notebook.json';
        const mine = files.filter(f => f.title === title || f.title === old).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
        const newest = mine[0];
        // a backup this browser never made or loaded: another browser's copy of this note — never replace it from here
        if (newest && !this.cfg.files[d.id] && this.twoWay()) { // (signed in again, or restored from a file on both)
          this.cfg.files[d.id] = { fileId: null, sig: null, csig: null, at: '1970-01-02T00:00:00.000Z' };
          let r = null; try { r = await this.pullOne(d.id, newest); } catch (e) {} if (!r) { delete this.cfg.files[d.id]; this.foreign.push(d.id); continue; }
          if (r === 'both' || r === 'keep') todo.push(d); continue;
        }
        const stale = !newest || (this.twoWay() && this.cfg.files[d.id] && (this.cfg.files[d.id].tr || this.cfg.files[d.id].up)) || newest.title !== title || (d.updated && new Date(d.updated).getTime() > new Date(newest.modifiedTime || 0).getTime() + 2000);
        if (stale) todo.push(d);
        else if (mine.length > 1) { for (const f of mine.slice(1)) { try { await this.call('trash_file', { fileId: f.id }); } catch (e) {} } }
      }
      if (this.twoWay()) for (const d of state.docs.values()) { const x = this.cfg.files[d.id]; if (d.trashed && x && !x.tr) todo.push(d); }
      // the note you have open first, then the most recently edited
      todo.sort((a, b) => (b.id === state.docId) - (a.id === state.docId) || String(b.updated || '').localeCompare(String(a.updated || '')));
      let done = 0, stop = null;
      for (let i = 0; i < todo.length; i++) {
        const d = todo[i];
        this.progress = 'backing up ' + (i + 1) + ' of ' + todo.length; this.render();
        this.lastErr = null;
        const r = await this.backupDoc(d.id, true, null, true);
        if (r === false) {
          const e = this.lastErr || {};
          this.failed.push({ id: d.id, title: d.title || 'Untitled', why: this.errText(e) });
          if (FATAL.has(e.code)) { stop = e; break; }            // nothing else will work until this is fixed
          if (e.code === 'rate_limited' || e.code === 'server_unavailable') await new Promise(r => setTimeout(r, Math.max(8000, e.retryAfterMs || 0)));
        } else if (r) done++;
        await new Promise(r => setTimeout(r, 400)); // be gentle with Drive
      }
      this.progress = '';
      if (!this.failed.length) { this.status = this.cfg.auto ? 'ok' : 'off'; this.msg = ''; this.lastAt = now(); this.cfg.lastAt = this.lastAt; this.saveCfg(); }
      else {
        this.status = 'error';
        const left = todo.length - done;
        this.msg = stop ? this.errText(stop) + (left > 1 ? ' (' + left + ' notes still to back up)' : '')
          : this.failed.length + ' of ' + todo.length + ' note' + (todo.length > 1 ? 's' : '') + ' couldn’t be backed up: ' + this.failed[0].why;
        if (!stop) { clearTimeout(this.timer); this.failed.forEach(f => this.dirty.add(f.id)); this.timer = setTimeout(() => this.flush(), 120000); }
      }
      const nf = this.foreign.length, fmsg = nf ? ' · ' + nf + ' note' + (nf > 1 ? 's here differ' : ' here differs') + ' from a copy another browser backed up — Load from Drive brings those in' : '';
      if (manual) toast(this.failed.length ? this.msg : (done ? 'Backed up ' + done + ' note' + (done > 1 ? 's' : '') + ' to Google Drive' : 'Everything is already backed up in Google Drive') + fmsg);
    } finally { this._list = null; this.syncing = false; this.progress = ''; this.render(); }
  },
  async backupAll(manual) { return this.syncAll(manual); },
  async setAuto(on) {
    this.cfg.auto = on; this.saveCfg(); this.status = on ? 'on' : 'off'; this.render();
    if (on) { toast(this.twoWay() ? 'Syncing…' : 'Backing up all notes to Google Drive…'); await this.backupAll(true); }
  },
  render() {
    const b = $('driveBtn'); if (!b) return;
    if (!this.mcp || (this.mcp.hidden && this.mcp.hidden())) { b.hidden = true; return; }
    const st = this.status; b.hidden = st !== 'error' && st !== 'busy'; // quiet while all is well; ⋯ › Google Drive opens the same menu
    const ago = this.lastAt ? fmtAgo(this.lastAt) : '';
    b.className = 'ib drive' + (st === 'error' ? ' warn' : st === 'busy' ? ' busy' : this.cfg.auto ? ' on' : '');
    const nf = (this.failed || []).length;
    b.title = this.progress ? 'Drive: ' + this.progress.replace('backing up ', '') : st === 'busy' ? 'Drive: saving…' : st === 'error' ? 'Drive: ' + (nf ? nf + ' not backed up' : 'error') + '. Click for details.' : this.cfg.auto ? 'Drive: backed up' + (ago ? ' ' + ago : '') : 'Drive backup off';
    b.innerHTML = '<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M6 15h8.5a3.5 3.5 0 0 0 .4-7A5 5 0 0 0 5.2 9 3 3 0 0 0 6 15z"/>' + (st === 'error' ? '<path d="M10 8v3M10 13h.01"/>' : this.cfg.auto && st !== 'busy' ? '<path d="M7.8 11.2l1.6 1.6 3-3.2"/>' : '') + '</svg>';
  },
  menu() {
    const ago = this.lastAt ? fmtAgo(this.lastAt) : 'never';
    const n = (this.failed || []).length;
    const items = [{ head: 'Google Drive backup' }];
    if (this.progress) items.push({ html: '<span class="dsub">Now ' + esc(this.progress) + '…</span>', fn: () => {} });
    else if (this.status === 'error') items.push({ html: '<span class="dsub warn" title="' + esc(this.msg) + '">' + esc(n ? n + ' note' + (n > 1 ? 's' : '') + ' not backed up' : this.msg) + '</span>', fn: () => {} });
    for (const f of (this.failed || []).slice(0, 4)) items.push({ html: '<span class="dfail" title="' + esc(f.why) + '">↳ ' + esc(f.title) + '</span>', fn: () => openDoc(f.id) });
    if (n > 4) items.push({ html: '<span class="dsub">+' + (n - 4) + ' more</span>', fn: () => {} });
    items.push({ html: 'Back up automatically<small>' + (this.cfg.auto ? esc(ago) : 'off') + '</small>', on: !!this.cfg.auto, fn: () => this.setAuto(!this.cfg.auto) });
    items.push({ html: 'Back up now', fn: () => this.backupAll(true) });
    items.push({ html: 'Load from Drive…', fn: () => this.openLoad() });
    if (this.cfg.folderUrl) items.push({ html: 'Open folder ↗', fn: () => window.open(this.cfg.folderUrl, '_blank', 'noopener') });
    openMenu($('driveBtn'), items);
    const m = document.querySelector('.menu'); if (m) m.classList.add('dmenu');
  },
  async list() { return (await this.folderFiles()).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || '')); },
  async fetchBackup(fileId) {
    const r = await this.call('download_file_content', { fileId });
    const b64 = r && (r.content || r.base64Content || r.data); if (!b64) throw { code: 'tool_error', message: 'empty file' };
    const bin = atob(b64); let bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()); // a big note, stored compressed
    const j = JSON.parse(new TextDecoder().decode(bytes));
    if (!j || j.format !== 'lecture-notebook' || !j.meta || !Array.isArray(j.blocks)) throw { code: 'tool_error', message: 'not a notebook backup' };
    return j;
  },
  async openLoad() {
    const m = modal('<div style="width:min(620px,calc(100vw - 48px))"><div style="display:flex;align-items:center;gap:8px"><b>Load from Google Drive</b><span class="grow"></span><button class="btn" data-x="cancel">Close</button></div><p class="hint">Backups in “' + DRIVE_FOLDER + '”. A note you add or restore stays in sync with its Drive copy (changes made in another browser come here, yours go there); “Load as a copy” makes a separate note. Loading never deletes anything: a note you already have is saved to its Versions before it’s replaced.</p><div class="drlist"><span class="hint">Looking in your Drive…</span></div></div>');
    let files = [];
    try { files = await this.list(); } catch (e) { m.querySelector('.drlist').innerHTML = '<p class="hint" style="color:var(--k-warn)">' + esc(this.errText(e)) + '</p>'; return; }
    const missing = files.filter(f => !this.localFor(f));
    const theirs = files.filter(f => { const id = this.localFor(f); return id && !this.cfg.files[id]; }); // here, but this browser never backed it up or loaded it
    const nAll = missing.length + theirs.length;
    m.querySelector('.drlist').innerHTML = files.length ? (nAll > 1 || theirs.length ? '<div style="margin:0 0 8px"><button class="btn go" data-dl="all">Bring back all ' + nAll + ' note' + (nAll > 1 ? 's' : '') + ' from Drive</button>' + (theirs.length ? '<p class="hint" style="margin:6px 0 0">' + theirs.length + ' of them ' + (theirs.length > 1 ? 'are' : 'is') + ' also here in a different copy (e.g. a demo note); the copy here is saved to Versions first.</p>' : '') + '</div>' : '') +
      files.map((f, k) => { const loc = this.localFor(f); return '<div class="vrow"><b>' + esc(String(f.title || '').replace(/( \[[\w-]{6}\])?\.notebook\.json$/, '')) + '</b><span class="hint">' + esc(H.fmtDate(f.modifiedTime)) + (loc ? (this.cfg.files[loc] ? ' · you have this note' : ' · a different copy is here') : '') + '</span><span class="grow"></span>' + (loc ? '<button class="btn" data-dl="copy" data-k="' + k + '">Load as a copy</button><button class="btn go" data-dl="replace" data-k="' + k + '">Restore this version</button>' : '<button class="btn go" data-dl="add" data-k="' + k + '">Add to my notes</button>') + '</div>'; }).join('')
      : '<p class="hint">No backups found yet. Turn on “Back up automatically” or click “Back up now”.</p>';
    m.addEventListener('click', async e => {
      const a = e.target.closest('[data-dl]'); if (!a) return; a.disabled = true; const old = a.textContent; a.textContent = 'Loading…';
      try {
        if (a.dataset.dl === 'all') { let n = 0; for (const f of missing) { await this.importBackup(await this.fetchBackup(f.id), 'add', f.id); n++; } for (const f of theirs) { await this.importBackup(await this.fetchBackup(f.id), 'replace', f.id); n++; } m.remove(); toast('Brought back ' + n + ' note' + (n > 1 ? 's' : '') + ' from Google Drive'); return; }
        const f = files[+a.dataset.k]; const j = await this.fetchBackup(f.id); const id = await this.importBackup(j, a.dataset.dl, f.id); m.remove(); openDoc(id);
        toast(a.dataset.dl === 'replace' ? 'Restored from Google Drive — your previous version is in Versions' : 'Loaded from Google Drive');
      } catch (er) { a.disabled = false; a.textContent = old; toast(er && er.code ? this.errText(er) : 'That file couldn’t be loaded (' + ((er && er.message) || 'error') + ')'); }
    });
  },
  localFor(f) { for (const [id, x] of Object.entries(this.cfg.files)) if (x.fileId === f.id && state.docs.has(id) && !state.docs.get(id).trashed) return id; const mm = String(f.title || '').match(/\[([\w-]{1,6})\]\.notebook\.json$/); if (mm) for (const id of state.docs.keys()) if (id.slice(-6) === mm[1] && !state.docs.get(id).trashed) return id; return null; },
  async fixImages(blocks, images) {
    for (const b of blocks) {
      const at = b.img ? [[b.img, 'asset'], [b.img, 'orig']] : b.ink ? [b.ink, ...(b.ink.shapes || [])].map(o => [o, 'img']) : [];
      for (const [o, key] of at) {
        const id = o[key]; if (!id || /^data:/.test(id)) continue;
        let ok = false; try { const r = await fetch(BLOB(id), { method: 'HEAD' }); ok = r.ok; } catch (e) {}
        if (ok || !images || !images[id] || !Store.assets) continue;
        try { const r = await this.call('download_file_content', { fileId: images[id] }); const bin = atob(r.content); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); const up = await Store.assets.upload(new Blob([bytes], { type: r.mimeType || 'image/png' }), { type: r.mimeType || 'image/png' }); o[key] = up.id; this.cfg.images[up.id] = images[id]; } catch (e) {}
      }
    }
  },
  // study data from a backup; a Recall sheet that is already here keeps its cards (the later edit of each card wins)
  async importStudy(id, st) {
    for (const [k, v] of Object.entries(st || {})) { const cur = await H.StudyDB.get(id, k); H.StudyDB.put(id, k, k === 'recall' && cur ? window.RecallView.merge(cur, v) : v); }
  },
  async importBackup(j, how, fileId, copyName, sync) { // sync: as it is on the other device, with its date and its place in the Trash
    const blocks = j.blocks.map(b => Object.assign({}, b));
    await this.fixImages(blocks, j.images);
    let meta = Object.assign({}, j.meta); const existing = state.docs.get(meta.id);
    if (how === 'copy' || (how === 'add' && existing)) { meta = Object.assign(meta, { id: uid('d'), title: (meta.title || 'Untitled') + (copyName || ' (from Drive)'), created: now() }); delete meta.typed; delete meta.from; }
    if (!sync) { delete meta.trashed; meta.updated = now(); }
    if (how === 'replace' && existing) {
      const cur = meta.id === state.docId ? ordered() : await Store.blocksOf(meta.id);
      try { await Store.saveVersion(meta.id, 'Before restoring from Google Drive', cur); } catch (e) {}
      const keep = new Set(blocks.map(b => b.id)); for (const b of cur) if (!keep.has(b.id)) Store.deleteBlock(meta.id, b.id);
    }
    if (!meta.trashed) state.docs.set(meta.id, meta); Store.saveDoc(meta); // (to the Trash: the notes list hears it from the store, and closes the note)
    for (const b of blocks) Store.saveBlock(meta.id, b, 0);
    await this.importStudy(meta.id, j.study);
    if (fileId && how !== 'copy' && !(how === 'add' && existing)) { this.cfg.files[meta.id] = { fileId, sig: null, csig: this.csig(meta, blocks, j.study), at: now(), tr: meta.trashed ? 1 : undefined }; this.saveCfg(); } // linked: kept in sync from now on
    if (Store.mode !== 'db' && Store.local.docs[meta.id]) { Store.local.docs[meta.id].blocks = Object.fromEntries(blocks.map(b => [b.id, clone(b)])); Store.persist(); }
    if (meta.id === state.docId && !meta.trashed) { // the open note: show the new content now (don't wait for storage to report it back)
      if (state.editing) { state.editing = null; state.field = null; }
      state.blocks = new Map(blocks.map(b => [b.id, clone(b)])); sortOrder(); renderAll();
      $('dtitle').value = meta.title || ''; $('dcourse').value = meta.course || '';
    }
    H.renderSide(); return meta.id;
  }
};
(function () { // every save marks the note for the next Drive backup
  const sb = Store.saveBlock.bind(Store), sd = Store.saveDoc.bind(Store), db = Store.deleteBlock.bind(Store);
  Store.saveBlock = (d, b, delay) => { sb(d, b, delay); Drive.mark(d); };
  Store.saveDoc = (m) => { sd(m); Drive.mark(m && m.id); };
  Store.deleteBlock = (d, id) => { db(d, id); Drive.mark(d); };
  const pd = Store.purgeDoc.bind(Store); Store.purgeDoc = (id) => { Drive.forget(id); return pd(id); };
})();
$('driveBtn').addEventListener('click', () => Drive.signin ? Drive.syncAll(true) : Drive.menu()); // (Google asks again now and then: one click)
window.__nbDrive = Drive; // the web edition's Settings turns backups on/off and starts them
setInterval(() => Drive.render(), 60000);
async function openVersions() {
  if (!state.docId) return;
  const m = modal('<div class="verlist"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><b>Versions</b><span class="grow"></span><button class="btn" data-v="save">Save</button><button class="ib" data-x="cancel" aria-label="Close" title="Close">✕</button></div><div class="vrows"><span class="hint">Loading…</span></div></div>');
  const draw = async () => {
    let vs = []; try { vs = await Store.versions(state.docId); } catch (e) {}
    m.querySelector('.vrows').innerHTML = vs.length ? vs.map(v => '<div class="vrow"><b>' + esc(v.label) + '</b><span class="hint">' + esc(H.fmtDate(v.created)) + ' · ' + v.blocks.length + ' blocks</span><span class="grow"></span><button class="btn" data-v="peek" data-id="' + v.id + '">Preview</button><button class="btn" data-v="restore" data-id="' + v.id + '">Restore</button></div>').join('') : '<p class="hint">No saved versions yet.</p>';
    m._vs = vs;
  };
  draw();
  m.addEventListener('click', async e => {
    const a = e.target.closest('[data-v]'); if (!a) return;
    if (a.dataset.v === 'save') { await Store.saveVersion(state.docId, 'Saved by you', ordered()); draw(); toast('Version saved'); return; }
    const v = (m._vs || []).find(x => x.id === a.dataset.id); if (!v) return;
    if (a.dataset.v === 'peek') { const L = v.blocks.sort((x, y) => x.pos - y.pos), w = modal('<div style="max-width:760px"><b>' + esc(v.label) + '</b> <span class="hint">' + esc(H.fmtDate(v.created)) + '</span><div class="paper" style="margin-top:10px;padding:20px 26px">' + L.map(b => '<div class="view" style="margin-bottom:6px">' + viewHtml(b) + '</div>').join('') + '</div><div style="text-align:right;margin-top:8px"><button class="btn" data-x="cancel">Close</button></div></div>'); w.querySelectorAll('.paper>.view').forEach((el, i) => { const bx = el.querySelector('.drawbox'); if (bx && L[i].ink) H.Ink.paint(bx, clone(L[i].ink)); }); return; }
    if (a.dataset.v === 'restore') {
      await Store.saveVersion(state.docId, 'Before restoring an older version', ordered());
      const before = snap([...state.blocks.keys()]);
      for (const id of [...state.blocks.keys()]) if (!v.blocks.find(b => b.id === id)) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
      for (const b of v.blocks) { state.blocks.set(b.id, clone(b)); Store.saveBlock(state.docId, b, 0); if (!(b.id in before)) before[b.id] = null; }
      record('restore version', before, Object.keys(before)); sortOrder(); document.querySelectorAll('.blk .slot').forEach(s => s.dataset.sig = ''); renderAll(); m.remove(); toast('Restored', 'Undo', undo);
    }
  });
}
async function maybeDailyVersion(id) {
  const key = 'nb.ver.' + id; const last = +(lsGet(key) || 0);
  if (Date.now() - last < 20 * 3600 * 1000 || state.blocks.size < 4) return;
  lsSet(key, String(Date.now()));
  try { await Store.saveVersion(id, 'Daily copy', ordered()); } catch (e) {}
}
// ---------------------------------------------------------------- the whole notebook as one file (v169): the file the website's
// "Restore from a backup file" reads, so notes move from here to the website (or to another account's copy)
async function backupNotebookFile() {
  if (Store.mode !== 'db' || !Store.db) { toast('Nothing to back up here yet'); return; }
  const PART = 150 * 1024 * 1024; // each .zip at most about this (one big PDF may make a part bigger)
  const m = modal('<div style="width:min(460px,calc(100vw - 48px));font:13px var(--f-ui)"><b>Back up whole notebook</b>' +
    '<p class="hint" data-bk="msg" style="margin:6px 0 0">Reading your notes…</p><div data-bk="bar" style="height:6px;border-radius:3px;background:var(--line);margin-top:8px;overflow:hidden;display:none"><i style="display:block;height:100%;width:0;background:var(--accent);transition:width .2s"></i></div>' +
    '<div data-bk="ch" style="display:flex;flex-direction:column;gap:6px;margin-top:10px"></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button></div></div>');
  let stop = false; m.querySelector('[data-x="cancel"]').addEventListener('click', () => { stop = true; });
  const gone = () => stop || !m.isConnected;
  const say = (t) => { const e = m.querySelector('[data-bk="msg"]'); if (e) e.textContent = t; };
  const bar = (f) => { const b = m.querySelector('[data-bk="bar"]'); if (!b) return; b.style.display = f == null ? 'none' : ''; if (f != null) b.firstChild.style.width = Math.round(Math.min(1, f) * 100) + '%'; };
  const ch = m.querySelector('[data-bk="ch"]');
  const MB = (n) => n >= 1e9 ? (n / 1e9).toFixed(1) + ' GB' : n < 1e6 ? 'under 1 MB' : Math.round(n / 1e6) + ' MB';
  const pl = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  // run fn over items, `n` at a time
  const pool = async (items, n, fn) => { let k = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length && !gone()) { const x = k++; await fn(items[x], x); } })); };
  // ---- the notes (several read at once)
  const docs = {};
  const col = async (p) => { try { return (await Store.db.collection(p).get()).docs.map(d => [d.id, plainData(d)]); } catch (e) { return []; } };
  const notesList = await col('docs'); let read = 0;
  await pool(notesList, 6, async ([id, mm]) => {
    if (mm) docs['docs/' + id] = mm;
    const subs = await Promise.all(['blocks', 'inkx', 'chat', 'study', 'versions'].map(sub => col('docs/' + id + '/' + sub).then(r => [sub, r])));
    for (const [sub, rows] of subs) for (const [k, v] of rows) if (v != null) docs['docs/' + id + '/' + sub + '/' + k] = v;
    read++; say('Reading your notes: ' + read + ' of ' + notesList.length + '…'); bar(read / Math.max(1, notesList.length));
  });
  if (gone()) return;
  for (const [key, c] of await col('courses')) {
    if (c) docs['courses/' + key] = c;
    for (const [k, v] of await col('courses/' + key + '/ann')) if (v != null) docs['courses/' + key + '/ann/' + k] = v;
  }
  bar(null);
  const notes = Object.keys(docs).filter(k => /^docs\/[^/]+$/.test(k)).length;
  // ---- the pictures and PDFs the notes and readings use (stored files have 32-character ids), with their sizes and types
  const idsIn = o => [...new Set((JSON.stringify(o).match(/"[0-9a-f]{32}"/g) || []).map(x => x.slice(1, -1)))], inUse = new Set(idsIn(Object.fromEntries(Object.entries(docs).filter(([k]) => !k.includes('/versions/')))));
  const info = {};
  if (Store.assets && Store.assets.list) { try { const L = await Store.assets.list(); for (const a of (L && L.assets) || []) info[a.id] = { size: a.sizeBytes, type: a.contentType }; } catch (e) {} }
  const ids = idsIn(docs).filter(id => inUse.has(id) || info[id]); // (an old version may show a picture that is gone)
  const known = ids.filter(id => info[id]);
  const all = known.reduce((a, id) => a + info[id].size, 0), pdf = known.filter(id => info[id].type === 'application/pdf').reduce((a, id) => a + info[id].size, 0);
  const sized = known.length === ids.length && ids.length > 0;
  say(pl(notes, 'note') + ', ' + pl(ids.length, 'picture') + ' and PDFs');
  const parts = (n) => Math.max(1, Math.ceil(n / PART));
  ch.innerHTML = '<button class="btn go" data-bk="all">Everything' + (sized ? ' · ' + MB(all) + (parts(all) > 1 ? ', about ' + parts(all) + ' files' : '') : '') + '</button><button class="btn" data-bk="nopdf">Without PDFs' + (sized ? ' · ' + MB(all - pdf) : '') + '</button>';
  const mode = await new Promise(res => { ch.addEventListener('click', e => { const b = e.target.closest('[data-bk]'); if (b) res(b.dataset.bk); }); m.querySelector('[data-x="cancel"]').addEventListener('click', () => res(null)); });
  if (!mode || gone()) return;
  ch.innerHTML = '';
  const want = ids.filter(id => !(mode === 'nopdf' && info[id] && info[id].type === 'application/pdf'));
  const total = want.reduce((a, id) => a + (info[id] ? info[id].size : 0), 0);
  // ---- saving: through the notebook's download service; a failure is shown, with Try again
  let dl = null; try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) {}
  const ask = (html, btns) => new Promise(res => { ch.innerHTML = '<div class="hint">' + html + '</div><div style="display:flex;gap:6px;flex-wrap:wrap">' + btns.map(([k, l, go]) => '<button class="btn' + (go ? ' go' : '') + '" data-bq="' + k + '">' + l + '</button>').join('') + '</div>';
    ch.querySelectorAll('[data-bq]').forEach(b => b.onclick = () => { ch.innerHTML = ''; res(b.dataset.bq); }); m.querySelector('[data-x="cancel"]').addEventListener('click', () => res('stop')); });
  const save = async (name, blob) => {
    if (!dl) return H.saveFile(name, blob);
    for (;;) {
      if (gone()) return false;
      say('Saving ' + name + ' (' + MB(blob.size) + ') — confirm the download…');
      try { await dl.save({ filename: name, data: blob }); return true; }
      catch (e) {
        const code = (e && e.code) || 'unavailable';
        if (code === 'rate_limited') { await new Promise(r => setTimeout(r, 2500)); continue; }
        const why = code === 'declined' ? 'The download of ' + esc(name) + ' was declined (or the prompt timed out).' : 'Saving ' + esc(name) + ' failed (' + esc(code) + (e && e.message ? ': ' + esc(String(e.message).slice(0, 120)) : '') + ').';
        if ((await ask(why, [['retry', 'Try again', true], ['stop', 'Stop']])) !== 'retry') { stop = true; return false; }
      }
    }
  };
  // ---- download the files 8 at a time, packing them into parts
  const fetchOne = async (id) => {
    for (let t = 0; t < 2; t++) {
      const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 120000);
      try { const r = await fetch(BLOB(id), { signal: ac.signal }); if (r.ok) { const b = await r.blob(); clearTimeout(tm); return b; } } catch (e) {}
      clearTimeout(tm); if (gone()) return null;
    }
    return null;
  };
  const day = now().slice(0, 10), set = uid('bk'), from = window.__web ? 'web' : 'claude.ai';
  const meta = (k) => ({ app: 'lecture-notebook', v: 2, set, part: k, saved: now(), from, files: {} });
  let k = 1, zip = new JSZip(), cur = meta(1), size = 0, files = 0, failed = 0, done = 0, bytes = 0; const saved = [];
  if (mode === 'nopdf') for (const key of Object.keys(docs)) { const v = docs[key]; if (/^courses\/[^/]+$/.test(key) && v && Array.isArray(v.readings))
    docs[key] = Object.assign({}, v, { readings: v.readings.map(r => r && r.kind !== 'link' && [r.asset, r.ann].some(id => id && info[id] && info[id].type === 'application/pdf') ? Object.assign({}, r, { missing: true }) : r) }); }
  zip.file('notebook.json', JSON.stringify({ app: 'lecture-notebook', v: 2, set, saved: now(), from, docs }), { compression: 'DEFLATE' });
  const flush = async (last) => {
    zip.file('backup.json', JSON.stringify(Object.assign(cur, { last: !!last })));
    say('Packing part ' + k + '…');
    const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
    const name = 'lecture-notebook-backup-' + day + (last && k === 1 ? '' : '-part' + k) + '.zip';
    if (!(await save(name, blob))) return false;
    saved.push(name); return true;
  };
  const progress = () => { say('Downloading pictures and PDFs: ' + done + ' of ' + want.length + (total ? ' (' + MB(bytes) + ' of ' + MB(total) + ')' : '') + (k > 1 ? ' · part ' + k : '') + '…'); bar(total ? bytes / total : done / Math.max(1, want.length)); };
  progress();
  const GROUP = 16;
  for (let g = 0; g < want.length && !gone(); g += GROUP) {
    const group = want.slice(g, g + GROUP), got = new Array(group.length);
    await pool(group, 8, async (id, x) => { got[x] = await fetchOne(id); done++; if (got[x]) bytes += got[x].size; progress(); });
    if (gone()) break;
    for (let x = 0; x < group.length; x++) {
      const id = group[x], b = got[x]; if (!b || !b.size) { failed++; continue; }
      const type = b.type || (info[id] && info[id].type) || 'application/octet-stream';
      if (mode === 'nopdf' && type === 'application/pdf') continue;
      if (size && size + b.size > PART) { bar(null); if (!(await flush(false))) break; k++; zip = new JSZip(); cur = meta(k); size = 0; progress(); }
      zip.file('files/' + id, b, { binary: true }); cur.files[id] = type; size += b.size; files++;
    }
  }
  bar(null);
  if (!gone()) await flush(true);
  if (!m.isConnected) return;
  if (!saved.length) { say('Nothing was saved.'); }
  else say((stop ? 'Stopped after ' : 'Done: ') + pl(saved.length, 'file') + ' saved, with ' + pl(notes, 'note') + ' and ' + files + ' pictures/PDFs' + (failed ? ' (' + failed + ' couldn’t be downloaded and are missing)' : '') + '.');
  if (saved.length) ch.innerHTML = '<div class="hint">' + saved.map(esc).join('<br>') + '</div><div class="hint" style="margin-top:4px">To open them on the website: <b>⋯ › Settings › Restore file</b>, and pick ' + (saved.length > 1 ? '<b>all ' + saved.length + ' files at once</b>' : 'this file') + '.</div>';
  const c = m.querySelector('[data-x="cancel"]'); c.textContent = 'Close'; c.removeAttribute('data-x'); c.onclick = () => m.remove();
}
window.__nbBackupFile = backupNotebookFile;
window.__nbFlush = async () => { Store.flushAll(); await Promise.all(Object.values(Store.chains)); return !Object.keys(Store.failed).length; }; // before a restore: everything typed is stored

// what app.js may use of this file
return {
  lsSafeSet, Store, touchDoc, setSave, PURGING, savePurging, Drive, openVersions, maybeDailyVersion, backupNotebookFile
};
};
