(function () {
'use strict';
const C = window.AnnCore;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const now = () => new Date().toISOString();
const uid = (p) => (p || 'b') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
// the database hands out frozen objects; anything we may edit must be a plain deep copy
const plainData = (snap) => { const v = snap.data(); return v == null ? v : JSON.parse(JSON.stringify(v)); };
const INK_CHUNK = 500; // strokes per stored chunk (~65 KB, well under the 256 KB document limit)
function strokeHash(st) { const z = st.z; if (z !== undefined && st._hz === z) return st._h; const t = z !== undefined ? z : JSON.stringify(st.p || ''); let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; if (z !== undefined) { st._hz = z; st._h = h; } return h; }
function chunkSig(part) { let h = part.length; for (const st of part) { h = (h * 31 + strokeHash(st)) | 0; const m = (st.t || '') + (st.c || '') + (st.w || '') + (st.q || '') + (st.fill || ''); for (let i = 0; i < m.length; i++) h = (h * 31 + m.charCodeAt(i)) | 0; } return h; }
// stored pictures/PDFs: served by claude.ai at /_blob/<id>; the web edition hands out local object URLs instead
const BLOB = (id) => (window.__blobURL && window.__blobURL(id)) || '/_blob/' + id;
// coloured / resized text: %%{c=red,s=lg}…%%
const STY_HEX = { red: '#B3261E', orange: '#B86E00', green: '#2E7D32', blue: '#2F5D8A', purple: '#7A3E9D', gray: '#7A828C', pink: '#C2185B', teal: '#00796B' };
const STY_SZ = { sm: 0.85, lg: 1.2, xl: 1.45 };
const clone = (o) => o == null ? null : JSON.parse(JSON.stringify(o, (k, v) => k.startsWith('_') ? undefined : v));
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || '');
// the shortcut key: ⌘ on a Mac (where Ctrl+F / B / A / E / K are the system's caret keys), Ctrl elsewhere
const MOD = e => isMac ? e.metaKey : e.ctrlKey;
// tooltips are written with ⌘ / ⌥: on Windows / Linux they read Ctrl+ / Alt+ (fixed the first time the mouse is over them)
document.addEventListener('mouseover', e => { const t = e.target && e.target.closest && e.target.closest('[title]'); if (!t || t._kt === t.title) return;
  t.title = isMac ? t.title.replace(/⌘\/Ctrl\+Shift\+/g, '⌘⇧').replace(/⌘\/Ctrl\+/g, '⌘') : t.title.replace(/⌘\/Ctrl\+/g, 'Ctrl+').replace(/⌘⇧/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace(/⌥/g, 'Alt+').replace(/⇧/g, 'Shift+'); t._kt = t.title; }, true);
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } }
// like lsSet, but when the browser's storage is full: drop old version snapshots and try again; if it still fails, show the sticky
// "storage is full" banner (and ask before the tab closes). Use it for anything the user typed (notes, chat, PDF marks, readings).
function lsSafeSet(k, v) {
  if (lsSet(k, v)) { if (typeof Store !== 'undefined' && Store.full && k !== 'nb.v1') Store.persist(); return true; }
  if (typeof Store !== 'undefined' && Store.mode === 'local' && Store.trimVersions() && lsSet(k, v)) return true;
  if (typeof Store !== 'undefined') Store.setFull(true); return false;
}

const KMAC = { '\\E': '\\mathbb{E}', '\\R': '\\mathbb{R}', '\\N': '\\mathbb{N}', '\\Z': '\\mathbb{Z}', '\\Q': '\\mathbb{Q}', '\\PP': '\\mathbb{P}', '\\F': '\\mathcal{F}', '\\B': '\\mathcal{B}',
  '\\iid': '\\overset{\\text{iid}}{\\sim}', '\\indep': '\\perp\\!\\!\\!\\perp', '\\eqd': '\\overset{d}{=}', '\\Var': '\\mathrm{Var}', '\\Cov': '\\mathrm{Cov}', '\\Corr': '\\mathrm{Corr}', '\\coloneqq': ':=', '\\dimn': '\\textcolor{gray}{#1}' };
// leftovers from the visual editor that KaTeX rejects: empty scripts (a'^{}), a superscript right after another (a^{\prime}^{2})
function tidyTex(t) { return C.tidyTex(t); }
const F = window.Formula; // js/formula.js
const KMK = new Map(); // perf: the same formulas are drawn again on every redraw (comments, previews, exports)
// a formula that can't be drawn shows its source quietly, in the same wrapper as a drawn one (so copy, search and comments treat it alike)
function km(tex, display) {
  tex = tidyTex(tex); const kk = (display ? 'D' : 'I') + tex; let h = KMK.get(kk); if (h != null) return h;
  const o = { displayMode: !!display, throwOnError: true, macros: Object.assign({}, KMAC), strict: false, trust: false };
  try { h = katex.renderToString(tex, o); }
  catch (e) {
    try { if (/Undefined control sequence/.test(e && e.message)) h = katex.renderToString(tex, Object.assign(o, { throwOnError: false, errorColor: '#8a6d5b', macros: Object.assign({}, KMAC) })); } catch (e2) {}
    if (h == null || h.includes('katex-error')) { h = '<span class="katex fbad" title="This formula isn’t finished: click it to edit"><span class="katex-mathml"><math><semantics><annotation encoding="application/x-tex">' + esc(tex) + '</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">' + esc(tex) + '</span></span>'; if (display) h = '<span class="katex-display">' + h + '</span>'; }
  }
  if (KMK.size > 5000) KMK.clear(); KMK.set(kk, h); return h;
}
// Older versions could draw math by guessing it from plain words, when a device was set to "words" or "symbols". Blocks from then (no mv) are still
// read that way on that device, so they look as they did; editing one turns what was guessed into real $ … $ formulas.
const GUESS_OLD = (() => { let v = lsGet('nb.mathOld'); if (v == null) { const m = lsGet('nb.fmode'); v = m === 'symbols' || (m === 'words' && lsGet('nb.fmode.ty') === '1') ? 'guess' : 'plain'; lsSet('nb.mathOld', v); } return v === 'guess'; })();
function asWritten(b, fn) { if (!GUESS_OLD || !b || b.mv) return fn(); C.setAutoMath(true); try { return fn(); } finally { C.setAutoMath(false); } }
function frozen(b) { if (!GUESS_OLD || b.mv) return b; b = Object.assign({}, b); freezeMath(b); return b; }
function freezeMath(b) {
  if (!GUESS_OLD || b.mv) return; const fz = (t) => { if (!t || typeof t !== 'string') return t; const d = document.createElement('div'); d.innerHTML = asWritten({}, () => RT.html(t)); return RT.ser(d); };
  if (b.type !== 'math' && b.type !== 'code') for (const k of ['text', 'title']) if (b[k]) b[k] = fz(b[k]);
  if (b.rows) b.rows = b.rows.map(r => r.map(fz)); if (b.img && b.img.cap) b.img = Object.assign({}, b.img, { cap: fz(b.img.cap) }); if (b.replies) b.replies = b.replies.map(r => Object.assign({}, r, { text: fz(r.text) })); b.mv = 2;
}

// ---------------------------------------------------------------- kinds, marks, types
const KINDS = {
  def: { label: 'Definition', num: true }, thm: { label: 'Theorem', num: true }, prop: { label: 'Proposition', num: true }, lem: { label: 'Lemma', num: true },
  cor: { label: 'Corollary', num: true }, claim: { label: 'Claim', num: true }, conj: { label: 'Conjecture', num: true }, ex: { label: 'Example', num: true }, pencil: { label: 'Exercise', num: true },
  proof: { label: 'Proof' }, prob: { label: 'Problem', num: true, own: true }, sol: { label: 'Solution' }, rmk: { label: 'Remark' }, intu: { label: 'Intuition' }, motiv: { label: 'Motivation' }, warn: { label: 'Watch out' }, fix: { label: 'Correction' }, sum: { label: 'Summary' }, outline: { label: 'Outline' }, read: { label: 'From the reading' }, ask: { label: 'Question for my teacher' }
};
const RECALL = new Set(['def', 'thm', 'prop', 'lem', 'cor', 'conj']);
const PREFIX = { def: 'def', defn: 'def', definition: 'def', thm: 'thm', theorem: 'thm', prop: 'prop', proposition: 'prop', lem: 'lem', lemma: 'lem', cor: 'cor', corollary: 'cor', conj: 'conj',
  ex: 'ex', eg: 'ex', pf: 'proof', proof: 'proof', rmk: 'rmk', remark: 'rmk', intuition: 'intu', intu: 'intu', motivation: 'motiv', motiv: 'motiv', mot: 'motiv', warn: 'warn', warning: 'warn',
  exercise: 'pencil', pencil: 'pencil', prob: 'prob', sol: 'sol', soln: 'sol', solution: 'sol', claim: 'claim', ask: 'ask', fix: 'fix', err: 'fix', correction: 'fix', erratum: 'fix', summary: 'sum', tldr: 'sum' };
// "Note: …", "Example: …", "Idea: …", "Ex. 3 shows…" start ordinary sentences: only these short forms also work with a full stop ("Thm. ")
const PREFIX_DOT = new Set(['def', 'defn', 'thm', 'prop', 'lem', 'cor', 'conj', 'pf', 'rmk', 'soln']);
// boxes that start in their title (a name: "Def (Markov chain)"); every other box starts in its body
const TITLE_FIRST = new Set(['def', 'thm', 'prop', 'lem', 'cor']);
const MARKS = {
  todo: { icon: '☐', label: 'To-do', key: '1' }, check: { icon: '⚑', label: 'Double-check', key: '2' }, ask: { icon: '?', label: 'Ask teacher', key: '3' },
  pencil: { icon: '✎', label: 'Try it myself', key: '4' }, star: { icon: '★', label: 'Important / exam', key: '5' }, error: { icon: '✗', label: 'Possible error', key: '6' },
  redo: { icon: '↻', label: 'Redo', key: '7' }
};
const TYPES = [
  ['p', 'Text', 'type, or start with /'], ['h1', 'Heading 1', '#'], ['h2', 'Heading 2', '##'], ['h3', 'Heading 3', '###'], ['math', 'Equation', '$$'],
  ['box:def', 'Definition', 'def:'], ['box:thm', 'Theorem', 'thm:'], ['box:prop', 'Proposition', 'prop:'], ['box:lem', 'Lemma', 'lem:'], ['box:cor', 'Corollary', 'cor:'],
  ['box:proof', 'Proof', 'pf:'], ['box:prob', 'Problem', 'prob:'], ['box:sol', 'Solution', 'sol:'], ['box:claim', 'Claim', 'claim:'], ['box:ex', 'Example', 'ex:'], ['box:pencil', 'Exercise', 'exercise:'], ['box:rmk', 'Remark', 'rmk:'], ['box:intu', 'Intuition', 'intu:'], ['box:motiv', 'Motivation', 'motiv:'], ['box:warn', 'Watch out', 'warn:'],
  ['box:fix', 'Correction', 'fix:'], ['box:sum', 'Summary', 'summary:'], ['box:ask', 'Question for my teacher', 'q:'], ['ink', 'Drawing / diagram', 'draw: · pen, shapes, arrows'], ['table', 'Table', 'grid'], ['image', 'Image', 'paste or upload'],
  ['code', 'Code', '```'], ['divider', 'Divider', '---']
];

// ---------------------------------------------------------------- state
const state = {
  sideSel: new Set(), sideAnchor: null,
  docs: new Map(), docId: null, blocks: new Map(), order: [], editing: null, field: null, side: 'outline', view: 'all',
  hlColor: lsGet('nb.hl') || 'yellow', nums: {}, backlinks: {}, unsub: null, loadedDoc: false, back: [], editingCmt: null,
  sel: new Set(), selAnchor: null, undo: [], redo: [], editBefore: null, markFilter: 'all', showDone: false, closed: JSON.parse(lsGet('nb.closed') || '{}'),
  find: { q: '', hits: [], i: -1, cs: false }, clip: null
};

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
    const pl = JSON.parse(JSON.stringify(ids[0])); const nx = ids.length - 1; this.nx[key] = nx;
    if (pl.ink) { delete pl.ink.nx; const s0 = own && this.csig[key] ? this.csig[key][0] : undefined; const sig = this.csig[key] = [s0]; for (let i = 1; i <= nx; i++) { const part = JSON.parse(JSON.stringify(ids[i].strokes || [])); sig[i] = chunkSig(part); pl.ink.strokes = (pl.ink.strokes || []).concat(part); } }
    return pl;
  },
  saveBlock(docId, b, delay) {
    const key = docId + '/' + b.id;
    clearTimeout(this.timers[key]);
    const go = () => {
      delete this.timers[key];
      if (delay && state.inkActive) { this.timers[key] = setTimeout(go, 400); return; } // never save in the middle of a stroke
      if (this.mode === 'db') { this.saveDb(docId, b, key); touchDoc(docId); return; }
      const body = clone(b); const d = this.local.docs[docId]; if (d) { d.blocks[b.id] = body; this.persist(); }
      touchDoc(docId);
    };
    if (delay) { setSave('busy'); this.timers[key] = setTimeout(go, delay); } else go();
  },
  // a drawing with many strokes is split into chunks of INK_CHUNK strokes; a save writes only the chunks that changed
  saveDb(docId, b, key) {
    const S = (b.ink && b.ink.strokes) || []; const nx = S.length > INK_CHUNK ? Math.ceil(S.length / INK_CHUNK) - 1 : 0; const old = this.nx[key] || 0;
    const sig = this.csig[key] || (this.csig[key] = []); const writes = [];
    for (let i = 1; i <= nx; i++) {
      const part = S.slice(i * INK_CHUNK, (i + 1) * INK_CHUNK); const sg = chunkSig(part); if (sig[i] === sg && i <= old) continue; sig[i] = sg;
      const ck = key + '#' + i, body = { b: b.id, i, strokes: clone(part) }; body.rv = this.rv[ck] = uid('r');
      const path = 'docs/' + docId + '/inkx/' + b.id + '-' + i; writes.push(() => this.db.doc(path).set(body));
    }
    for (let i = nx + 1; i <= old; i++) { sig[i] = undefined; const path = 'docs/' + docId + '/inkx/' + b.id + '-' + i; writes.push(() => this.db.doc(path).delete()); }
    this.nx[key] = nx;
    let body;
    if (b.ink && S.length > INK_CHUNK) { const { ink, ...rest } = b; body = clone(rest); const { strokes, ...ir } = ink; body.ink = Object.assign(clone(ir), { strokes: clone(S.slice(0, INK_CHUNK)), nx }); }
    else { body = clone(b); if (body.ink) delete body.ink.nx; }
    delete body.rv; const hs = b.ink ? chunkSig(S.slice(0, INK_CHUNK)) + '|' + nx + '|' + JSON.stringify(Object.assign({}, body, { ink: Object.assign({}, body.ink, { strokes: 0 }) })) : null;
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
      for (const d of s.docs) { const raw = d.data(); if (!raw) continue; const nx = (raw.ink && raw.ink.nx) || 0; const ids = [raw]; for (let i = 1; i <= nx; i++) ids.push((cm[d.id] && cm[d.id][i]) || { strokes: [] }); const pl = JSON.parse(JSON.stringify(raw)); if (pl.ink) { delete pl.ink.nx; for (let i = 1; i <= nx; i++) pl.ink.strokes = (pl.ink.strokes || []).concat(JSON.parse(JSON.stringify(ids[i].strokes || []))); } out.push(pl); } return out; }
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
  flushAll() { for (const k of Object.keys(this.timers)) { clearTimeout(this.timers[k]); delete this.timers[k]; const [d, b] = k.split('/'); const blk = state.blocks.get(b); if (blk && d === state.docId) this.saveBlock(d, blk, 0); } }
};
let touchT = null;
function touchDoc(docId) { if (state.noTouch || Store.quiet) return; /* review/study state is not an edit: the note keeps its place in Recent */ clearTimeout(touchT); touchT = setTimeout(() => { const m = state.docs.get(docId); if (m) { m.updated = now(); Store.saveDoc(m); } }, 4000); }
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
function toast(msg, action, fn) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = '<span>' + esc(msg) + '</span>' + (action ? '<button>' + esc(action) + '</button>' : '');
  if (action) t.querySelector('button').onclick = () => { t.remove(); fn(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), action ? 6000 : 2600);
}

// ---------------------------------------------------------------- history (undo / redo for block-level changes)
// undo snapshots: drawings copy each stroke shallowly (points are an immutable string), not the whole page through JSON
function snapBlock(b) {
  if (!b || !b.ink || !Array.isArray(b.ink.strokes)) return clone(b);
  const { ink, ...rest } = b; const o = clone(rest);
  const strokes = ink.strokes.map(st => { const c = {}; for (const k in st) if (k[0] !== '_') c[k] = Array.isArray(st[k]) ? st[k].slice() : st[k]; return c; });
  const { strokes: _s, ...ir } = ink; o.ink = Object.assign(clone(ir), { strokes }); o._fast = 1; return o;
}
function snap(ids) { const m = {}; for (const id of ids) m[id] = snapBlock(state.blocks.get(id)); return m; }
function sameSnap(a, b) { // cheap test for drawings; JSON for everything else
  const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) return false;
  for (const id of ka) { const x = a[id], y = b[id]; if (!x || !y) { if (x !== y) return false; continue; }
    if (x._fast || y._fast) { if (!x._fast || !y._fast || !x.ink || !y.ink) return false; const sx = x.ink.strokes || [], sy = y.ink.strokes || []; if (sx.length !== sy.length) return false; for (let i = 0; i < sx.length; i++) if (sx[i].z !== sy[i].z || sx[i].c !== sy[i].c || sx[i].w !== sy[i].w || (sx[i].p || []).length !== (sy[i].p || []).length) return false;
      const { ink: ix, ...rx } = x, { ink: iy, ...ry } = y; const { strokes: a1, ...ox } = ix, { strokes: b1, ...oy } = iy; if (snapJ(rx) !== snapJ(ry) || JSON.stringify(ox) !== JSON.stringify(oy)) return false; }
    else if (snapJ(x) !== snapJ(y)) return false; }
  return true;
}
function snapJ(o) { return JSON.stringify(o, (k, v) => k === 'updated' ? undefined : v); } // clicking in and out of a block only bumps its time: not an undo step
function record(label, before, ids) {
  const after = snap(ids || Object.keys(before));
  if (sameSnap(before, after)) return;
  state.undo.push({ label, before, after, doc: state.docId }); if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
}
// changes made by fn count as one undo step
function oneStep(label, fn) {
  const n = state.undo.length, last = state.undo[n - 1], r = fn(), l = state.undo.slice(last ? state.undo.lastIndexOf(last) + 1 : 0); if (l.length < 2 || l.some(e => e.ink)) return r;
  state.undo.splice(-l.length, l.length, { label, doc: state.docId, before: Object.assign({}, ...l.slice().reverse().map(e => e.before)), after: Object.assign({}, ...l.map(e => e.after)) }); return r;
}
// handwriting is recorded as small deltas (strokes added / erased), never as copies of a page holding thousands of strokes
function recordInk(label, id, op) { if (typeof Ink !== 'undefined' && Ink.ext && Ink.ext[id]) return; state.undo.push(Object.assign({ label, doc: state.docId, ink: id }, op)); if (state.undo.length > 200) state.undo.shift(); state.redo = []; }
function findStroke(arr, s) { let i = arr.indexOf(s); if (i < 0) i = arr.findIndex(x => x.z === s.z && x.c === s.c && x.w === s.w && x.t === s.t); return i; }
function applyInkOp(e, dir) {
  const t0 = performance.now(); try { applyInkOp0(e, dir); } finally { if (typeof NBSTATS !== 'undefined') NBSTATS.op = performance.now() - t0; }
}
function applyInkOp0(e, dir) {
  const b = state.blocks.get(e.ink); if (!b || !b.ink) return; const S = b.ink.strokes; const dirty = []; let delta = 0;
  if (e.add) { if (dir < 0) { for (const s of e.add) { const i = findStroke(S, s); if (i >= 0) { dirty.push(S.splice(i, 1)[0]); delta--; } } } else { let at = Math.min(e.at, S.length); for (const s of e.add) { S.splice(at++, 0, s); dirty.push(s); delta++; } } }
  if (e.rm) { if (dir < 0) { for (let j = e.rm.length - 1; j >= 0; j--) { const [i, s] = e.rm[j]; S.splice(Math.min(i, S.length), 0, s); dirty.push(s); delta++; } } else { for (const [, s] of e.rm) { const i = findStroke(S, s); if (i >= 0) { dirty.push(S.splice(i, 1)[0]); delta--; } } } }
  Store.saveBlock(state.docId, b, 600);
  const c = Ink.ctl[e.ink]; if (c && c.box && c.box.isConnected) { c.sel.clear(); Ink.cacheDirty(c.box, b.ink, dirty, delta); c.repaint(); Ink.syncBars(); } else { sortOrder(); renderAll(); }
}
function change(label, ids, fn) {
  // a block being typed in: its typing so far is its own undo step, and the edit restarts from here (else undoing the typing later would also undo this change)
  const ed = state.editing && state.editBefore && !inkEditing(); if (ed) record('edit', state.editBefore, Object.keys(state.editBefore));
  const before = snap(ids); const r = fn(); const extra = Array.isArray(r) ? r : []; const all = [...new Set(ids.concat(extra))]; for (const id of extra) if (!(id in before)) before[id] = null; record(label, before, all);
  if (ed && state.editing && state.editBefore) state.editBefore = snap(Object.keys(state.editBefore));
  return r; }
// Comments and answers arrive while you type and are not part of an edit's undo step: putting back an old copy of a block keeps the threads it has now.
// Only what the undone change itself did to them (e.g. a block turned into a comment) is taken back. was = the other side of that change
function keepThreads(now, to, was, typing) {
  now = now || []; to = to || []; was = was || []; if (typing) return now; const J = JSON.stringify, by = (l, x) => l.find(y => y.id === x.id);
  return to.filter(x => by(now, x) || !by(was, x)).map(x => { const n = by(now, x), w = by(was, x); return n && (!w || J(n) !== J(w)) ? n : x; }).concat(now.filter(x => !by(to, x) && !by(was, x)));
}
function applySnap(m, was, typing) {
  const had = { comments: [], folds: [] }; for (const id of Object.keys(m)) { const b = state.blocks.get(id); if (b) for (const k in had) had[k].push(...(b[k] || [])); }
  for (const [id, b] of Object.entries(m)) {
    if (b) { const nb = clone(b), cur = state.blocks.get(id);
      for (const k in had) { const l = cur ? keepThreads(cur[k], b[k], (was[id] || {})[k], typing) : (b[k] || []).map(x => had[k].find(y => y.id === x.id) || x); if (l.length) nb[k] = clone(l); else delete nb[k]; }
      state.blocks.set(id, nb); Store.saveBlock(state.docId, nb, 0); }
    else if (state.blocks.has(id)) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
    const el = $('b-' + id); if (el) { const s = el.querySelector('.slot'); if (s) s.dataset.sig = ''; }
  }
  sortOrder(); renderAll();
}
function inkEditing() { const eb = state.editing && state.blocks.get(state.editing); return !!(eb && eb.type === 'ink'); }
function repaintInk() { for (const c of Object.values(Ink.ctl)) { if (!document.body.contains(c.box)) { delete Ink.ctl[c.id]; continue; } c.sel.clear(); c.repaint(); } Ink.syncBars(); }
function undo() {
  if (state.editing && !inkEditing()) stopEdit();
  const e = state.undo.pop(); if (!e) { toast('Nothing to undo'); return; }
  if (e.doc !== state.docId) { toast('That change was in other notes'); return; }
  if (e.ink) { applyInkOp(e, -1); state.redo.push(e); return; }
  if (e.run) { e.run(-1); state.redo.push(e); toast('Undid: ' + e.label); return; } // a change outside the blocks (Recall)
  applySnap(e.before, e.after, e.label === 'edit'); state.redo.push(e); repaintInk(); toast('Undid: ' + e.label);
}
function redo() {
  if (state.editing && !inkEditing()) stopEdit();
  const e = state.redo.pop(); if (!e) { toast('Nothing to redo'); return; }
  if (e.doc !== state.docId) return;
  if (e.ink) { applyInkOp(e, 1); state.undo.push(e); return; }
  if (e.run) { e.run(1); state.undo.push(e); toast('Redid: ' + e.label); return; }
  applySnap(e.after, e.before, e.label === 'edit'); state.undo.push(e); repaintInk(); toast('Redid: ' + e.label);
}

// ---------------------------------------------------------------- numbering, labels, refs
function ordered() { return state.order.map(id => state.blocks.get(id)).filter(Boolean); }
function sortOrder() { state.order = [...state.blocks.values()].sort((a, b) => a.pos - b.pos).map(b => b.id); }
function computeNums() {
  const nums = {}; let n = 0, pn = 0, eq = 0, fig = 0, h1 = 0, h2 = 0, h3 = 0;
  const OWNH = /^\s*((?:\d+|[IVX]+|[A-Z])(?:\.\d+)*)\.?\s+\S/;
  const ownDoc = ordered().some(b => /^h[123]$/.test(b.type) && OWNH.test(b.text || '')); // the notes carry their own section numbers
  for (const b of ordered()) {
    const own = /^h[123]$/.test(b.type) && ((b.text || '').match(OWNH) || (ownDoc && [0, plain(b.text || '').slice(0, 24)]));
    if (own) { if (b.type === 'h1') { h1++; h2 = 0; h3 = 0; } else if (b.type === 'h2') { h2++; h3 = 0; } else h3++; nums[b.id] = { label: '§' + own[1], num: '' }; }
    else if (b.type === 'h1') { h1++; h2 = 0; h3 = 0; nums[b.id] = { label: '§' + h1, num: '' + h1 }; }
    else if (b.type === 'h2') { h2++; h3 = 0; nums[b.id] = { label: '§' + (h1 ? h1 + '.' : '') + h2, num: (h1 ? h1 + '.' : '') + h2 }; }
    else if (b.type === 'h3') { h3++; nums[b.id] = { label: '§' + (h1 ? h1 + '.' : '') + (h2 ? h2 + '.' : '') + h3, num: (h1 ? h1 + '.' : '') + (h2 ? h2 + '.' : '') + h3 }; }
    else if (b.type === 'math') { eq++; nums[b.id] = { label: '(' + eq + ')', num: '' + eq, eq: true }; }
    else if (b.type === 'image' || b.type === 'ink') { fig++; nums[b.id] = { label: 'Figure ' + fig, num: '' + fig }; }
    else if (b.type === 'box') {
      const K = KINDS[b.kind] || KINDS.rmk;
      if (K.own) { pn++; const no = b.no || '' + pn; nums[b.id] = { label: K.label + ' ' + no, num: no }; }
      else if (K.num) { n++; nums[b.id] = { label: K.label + ' ' + n, num: '' + n }; }
      else if (b.kind === 'proof') { const m = (b.title || '').match(/@\[([^\]]+)\]/); nums[b.id] = { label: 'Proof', of: m ? m[1] : null }; }
      else nums[b.id] = { label: K.label + (b.title ? ' (' + plain(b.title).slice(0, 30) + ')' : '') };
    } else if (b.type === 'p' || b.type === 'code' || b.type === 'table' || b.type === 'widget') nums[b.id] = { label: '“' + plain(b.text || b.ask || '').split(/\s+/).slice(0, 4).join(' ') + '…”' };
  }
  for (const id of Object.keys(nums)) if (nums[id].of && nums[nums[id].of]) nums[id].label = 'Proof of ' + nums[nums[id].of].label;
  state.nums = nums;
  const bl = {};
  for (const b of ordered()) { if (b.kind === 'outline') continue; for (const r of refsIn(b)) (bl[r] = bl[r] || []).includes(b.id) || bl[r].push(b.id); } // an outline links to everything; listing it under each block is clutter
  state.backlinks = bl;
}
function plain(src) { return String(src || '').replace(/@\[[^\]]+\]/g, '').replace(/\\\$/g, '\uE003').replace(/[$*_=?`\uE0A0\uE0A1]/g, '').replace(/\uE003/g, '$').replace(/\\([\^~])/g, '$1').replace(/\s+/g, ' ').trim(); }
function srcOf(b) { return (b.text || '') + ' ' + (b.title || '') + ' ' + ((b.img && b.img.cap) || '') + ' ' + (b.rows ? b.rows.flat().join(' ') : '') + ' ' + ((b.ink && b.ink.cap) || ''); }
function refsIn(b) { const out = []; srcOf(b).replace(/@\[([^\]]+)\]/g, (m, id) => { out.push(id); return m; }); return out; }
function refHtml(id) {
  const n = state.nums[id]; const t = state.blocks.get(id);
  if (!t) return '<a class="ref broken" title="This block was deleted">?? deleted</a>';
  const tip = t.title ? plain(t.title) : plain(t.text || '').slice(0, 80);
  return '<a class="ref" data-ref="' + esc(id) + '" href="#b-' + esc(id) + '" title="' + esc(tip) + '">' + esc(n ? n.label : 'here') + '</a>';
}
const ctxHtml = { ref: refHtml };
function textHtml(src) { return C.noteToHtml(src || '', km, ctxHtml); }
function claudeHtml(src) { C.setRealTex(true); try { return textHtml(src); } finally { C.setRealTex(false); } } // Claude's own words: its LaTeX is shown as written
function inlineHtml(src) { return textHtml(src).replace(/^<p>([\s\S]*)<\/p>$/, '$1'); }
// an equation block's rows, one per line (a LaTeX environment may run over several lines), and how one row reads
function eqRows(src) {
  const out = []; let open = '';
  for (const l of bareTex(src).split('\n').map(l => l.trim()).filter(Boolean)) {
    const t = open ? open + ' ' + l : l; if ((t.match(/\\begin\{/g) || []).length > (t.match(/\\end\{/g) || []).length) { open = t; continue; } open = ''; out.push(t);
  }
  if (open) out.push(open); return out.length > 1 ? out.map(l => l.replace(/\s*\\\\$/, '')).filter(Boolean) : out;
}
function eqRowTex(src) {
  const mk = /^\s*([\uE0A0\uE0A1])/.exec(String(src || '')); if (mk && mk[1] === C.FX) return l => F.toTex(l).tex;
  if (mk) return l => { if (C.isTexLike(l)) return C.mathToLatex(l); try { return C.typstToTex(l); } catch (e) { return C.tyErrTex(l); } }; // typed in Typst, before short forms and LaTeX could be mixed
  return l => /\\[a-zA-Z]/.test(l) && !/[a-z]{4,}\s[a-z]{3,}/.test(l.replace(/\\[a-zA-Z]+/g, '')) ? C.mathToLatex(l) : C.mathToLatex(C.rewritePhrases(l));
}
function mathBlockTex(src) {
  const rows = eqRows(src), cv = eqRowTex(src); if (rows.length <= 1 && (!(rows[0] || '').includes('&') || /^\s*[\uE0A0\uE0A1]/.test(src))) return cv(rows[0] || '');
  const amp = rows.map(l => /(^|[^\\])&/.test(l.replace(/\\begin\{(\w+\*?)\}[\s\S]*?\\end\{\1\}|"[^"]*"|\b(?:cases|mat)\(.*\)/g, ''))), any = amp.some(Boolean);
  return '\\begin{aligned}' + rows.map((l, i) => (any && (amp[i] || String(src).trim()[0] !== C.TY) ? '' : '&') + unAligned(cv(l))).join('\\\\') + '\\end{aligned}';
}
// one row of a multi-line equation comes back wrapped in its own aligned when it has an &: unwrap it, so all the rows line up on their &
function unAligned(t) { const m = String(t).match(/^\s*\\begin\{aligned\}([\s\S]*)\\end\{aligned\}\s*$/); return m && !/\\begin\{aligned\}|\\\\/.test(m[1]) ? m[1] : t; }
// text → equation block: "$x$" in a paragraph becomes just the formula, and the words around it stay as words
function textToEq(text) {
  const t = String(text || '').trim(); if (!t) return '';
  const flat = []; const walk = (a) => { for (const n of a) { if (n.t === 'math' || n.t === 'dmath') flat.push({ m: formulaSrc(n.src, n.v) }); else if (n.t === 'text') flat.push({ v: n.v }); else if (Array.isArray(n.v)) walk(n.v); else if (n.v != null) flat.push({ v: String(n.v) }); } };
  try { walk(C.parseInline(t.replace(/\n+/g, ' '))); } catch (e) { return t; }
  if (!flat.some(x => x.m)) return eqStore(flat.map(x => x.v).join('')); // no $ … $: the text is the equation
  return eqStore(flat.map(x => x.m || (/[A-Za-z]/.test(x.v) ? '"' + x.v.replace(/"/g, '').replace(/\s+/g, ' ').trim() + '"' : x.v.trim())).filter(Boolean).join(' '));
}
// equation block → text: the equation comes back as a displayed formula ($ … $)
function eqToText(src) { const s = String(src || '').trim(); if (!s) return s; const rows = eqRows(s); return '$ ' + (rows.length === 1 && /^[\uE0A0\uE0A1]/.test(s) ? s[0] + rows[0] : mathBlockTex(s)) + ' $'; }
// ---- copying PART of a formula (Nov 10: "when I copy I just want the parts I selected")
// KaTeX draws a formula as pieces (.base) that break after each = + − … at the top level; split the LaTeX the same way so the selected
// pieces map back to their source. null when the split doesn't line up with the drawing (then the whole formula is copied).
function texParts(tex) { const t = texPieces(tex); return t ? t.parts.map(p => tex.slice(p.a, p.b)) : null; }
// the formula's top-level pieces (what KaTeX can break the line after) and, inside each, its top-level items with their place in the LaTeX
function texPieces(tex) {
  try {
    const nodes = katex.__parse(tex, { macros: Object.assign({}, KMAC), strict: false, throwOnError: true });
    const cls = (n) => !n ? 'mord' : n.type === 'atom' ? 'm' + n.family : (n.type === 'op' || n.type === 'operatorname') ? 'mop' : n.type === 'xArrow' ? 'mrel' : n.type === 'mclass' ? n.mclass : n.type === 'supsub' ? cls(n.base) : (n.type === 'kern' || n.type === 'spacing') ? 'sp' : 'mord';
    const K = nodes.map(cls); const ns = K.map((c, i) => i).filter(i => K[i] !== 'sp');
    for (let k = 0; k < ns.length; k++) { const i = ns[k]; if (K[i] !== 'mbin') continue; const p = k ? K[ns[k - 1]] : 'leftmost', nx = k < ns.length - 1 ? K[ns[k + 1]] : 'rightmost';
      if (['leftmost', 'mbin', 'mopen', 'mrel', 'mop', 'mpunct'].includes(p) || ['rightmost', 'mrel', 'mclose', 'mpunct'].includes(nx)) K[i] = 'mord'; }
    // where each top-level item sits in the LaTeX (KaTeX doesn't record it for every item): read the LaTeX the same way, item by item
    const sp = texTopSpans(tex); if (!sp || sp.length !== nodes.length) return null;
    const st = sp.map(x => x[0]), en = sp.map((x, i) => i < sp.length - 1 ? sp[i + 1][0] : tex.length);
    const parts = []; let cur = { a: 0, items: [] };
    for (let i = 0; i < nodes.length; i++) {
      if (K[i] !== 'sp') cur.items.push({ a: st[i], b: en[i] });
      if (K[i] !== 'mbin' && K[i] !== 'mrel') continue; let j = i; while (j + 1 < nodes.length && K[j + 1] === 'sp') j++;
      if (j >= nodes.length - 1) { i = j; continue; }
      const at = st[j + 1]; cur.b = at; parts.push(cur); cur = { a: at, items: [] }; i = j;
    }
    cur.b = tex.length; parts.push(cur);
    return { parts };
  } catch (e) { return null; }
}
// top-level items of a LaTeX formula as [start, end]: a command with its arguments, a {group}, \left…\right, \begin…\end or one character,
// each with its ^ _ ' scripts. Spacing commands (\, \; \quad …) are items of their own, as in KaTeX.
const TEX_ARGS = { frac: 2, dfrac: 2, tfrac: 2, cfrac: 2, binom: 2, dbinom: 2, tbinom: 2, genfrac: 6, overset: 2, underset: 2, stackrel: 2, textcolor: 2, colorbox: 2, href: 2,
  sqrt: 1, text: 1, textrm: 1, textbf: 1, textit: 1, mathrm: 1, mathbf: 1, mathit: 1, mathbb: 1, mathcal: 1, mathscr: 1, mathfrak: 1, mathsf: 1, mathtt: 1, boldsymbol: 1, bm: 1, operatorname: 1, 'operatorname*': 1,
  hat: 1, bar: 1, tilde: 1, vec: 1, dot: 1, ddot: 1, check: 1, breve: 1, acute: 1, grave: 1, widehat: 1, widetilde: 1, overline: 1, underline: 1, overbrace: 1, underbrace: 1, overrightarrow: 1, boxed: 1, phantom: 1, color: 1,
  xrightarrow: 1, xleftarrow: 1, xRightarrow: 1, xLeftarrow: 1, xleftrightarrow: 1, xmapsto: 1, pmod: 1, mbox: 1, dimn: 1, cancel: 1, not: 1 };
const TEX_SPACE = /^\\(,|;|:|!|quad|qquad| |enspace|thinspace|medspace|thickspace)$/;
function texTopSpans(t) {
  let i = 0; const n = t.length; const out = [];
  const ws = () => { while (i < n && /\s/.test(t[i])) i++; };
  const group = () => { let d = 0; for (; i < n; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '{') d++; else if (t[i] === '}') { d--; if (!d) { i++; return true; } } } return false; };
  const cmd = () => { let j = i + 1; if (/[A-Za-z]/.test(t[j] || '')) { while (j < n && /[A-Za-z]/.test(t[j])) j++; if (t[j] === '*') j++; } else j++; const name = t.slice(i + 1, j); i = j; return name; };
  const arg = () => { ws(); if (i >= n) return; if (t[i] === '{') return group(); if (t[i] === '\\') { cmd(); return; } i++; };
  const one = () => { // one item, without scripts; returns false for spacing
    const c = t[i];
    if (c === '{') { group(); return true; }
    if (c === '\\') {
      const s0 = i; const name = cmd();
      if (TEX_SPACE.test('\\' + name)) return false;
      if (name === 'left') { let d = 1; while (i < n && d) { if (t.startsWith('\\left', i) && !/[A-Za-z]/.test(t[i + 5] || '')) { d++; i += 5; continue; } if (t.startsWith('\\right', i) && !/[A-Za-z]/.test(t[i + 6] || '')) { d--; i += 6; if (!d) { ws(); if (t[i] === '\\') cmd(); else i++; } continue; } i++; } return true; }
      if (name === 'begin') { const m = t.slice(i).match(/^\{([^}]*)\}/); if (!m) return true; const env = m[1]; const end = t.indexOf('\\end{' + env + '}', i); i = end < 0 ? n : end + 6 + env.length; return true; }
      if (name === 'sqrt' || /^x[A-Za-z]*arrow$|^xmapsto$/.test(name)) { ws(); if (t[i] === '[') { const e = t.indexOf(']', i); i = e < 0 ? n : e + 1; } }
      for (let k = 0; k < (TEX_ARGS[name] || 0); k++) arg();
      return s0 !== i;
    }
    i++; return true;
  };
  ws();
  while (i < n) {
    const s0 = i; const real = one(); if (!real) { out.push([s0, i]); ws(); continue; }
    for (;;) { const k = i; ws(); if (t[i] === '^' || t[i] === '_') { i++; arg(); continue; } if (t[i] === "'") { i++; continue; } i = k; break; }
    out.push([s0, i]); ws();
  }
  return out;
}
// the LaTeX of the selected part of a drawn formula (kEl = .katex or .katex-display), or null for "all of it":
// item by item when the drawing lines up with the LaTeX's items, else piece by piece (between = + − …)
function partialTex(kEl, range) {
  const k = kEl.classList.contains('katex') ? kEl : kEl.querySelector('.katex'); if (!k) return null;
  const a = k.querySelector('annotation'); if (!a) return null; const tex = a.textContent.trim();
  const bases = [...k.querySelectorAll(':scope > .katex-html > .base')]; const tp = texPieces(tex); if (!tp || tp.parts.length !== bases.length) return null;
  // part of el really selected (a selection that only touches its edge doesn't count)
  const hit = (el) => { try { const q = document.createRange(); q.selectNodeContents(el); const qe = q.cloneRange(); qe.collapse(false); const qs = q.cloneRange(); qs.collapse(true);
    return qe.comparePoint(range.startContainer, range.startOffset) < 0 && qs.comparePoint(range.endContainer, range.endOffset) > 0; } catch (e) { return false; } };
  const spans = []; let fine = true;
  bases.forEach((b, bi) => { const kids = [...b.children].filter(c => !c.classList.contains('strut') && !c.classList.contains('mspace')); const its = tp.parts[bi].items;
    if (kids.length === its.length) kids.forEach((c, i) => spans.push({ a: its[i].a, b: its[i].b, on: hit(c) })); else { fine = false; } });
  let on;
  if (fine && spans.length) on = spans; else on = tp.parts.map((p, i) => ({ a: p.a, b: p.b, on: hit(bases[i]) }));
  const i = on.findIndex(x => x.on); let j = -1; on.forEach((x, k2) => { if (x.on) j = k2; });
  if (i < 0 || (i === 0 && j === on.length - 1)) return null;
  return tex.slice(on[i].a, on[j].b).trim() || null;
}
// "Theorem 3", "Thm 3", "Def. 2", "eq (1)", "§2" in plain text -> stable @[id] references
const REFWORDS = { theorem: 'Theorem', thm: 'Theorem', definition: 'Definition', defn: 'Definition', def: 'Definition', proposition: 'Proposition', prop: 'Proposition', lemma: 'Lemma', lem: 'Lemma',
  corollary: 'Corollary', cor: 'Corollary', example: 'Example', ex: 'Example', exercise: 'Exercise', conjecture: 'Conjecture', conj: 'Conjecture', claim: 'Claim', problem: 'Problem', prob: 'Problem', figure: 'Figure', fig: 'Figure' };
function autoLink(text, selfId) {
  if (!text) return text;
  computeNums();
  const byLabel = {}; for (const [id, n] of Object.entries(state.nums)) if (id !== selfId) byLabel[n.label.toLowerCase()] = id;
  const ext = (state.noLink && state.noLink[selfId]) || new Set(); // numbers in text pasted from elsewhere (noAutoLink)
  let out = text.replace(/(^|[^@\w\[])(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|conj|claim|problem|prob|figure|fig)\.?\s?(\d+)\b/gi, (m, pre, w, n) => {
    const k = (REFWORDS[w.toLowerCase()] + ' ' + n).toLowerCase(); const id = !ext.has(k) && byLabel[k]; return id ? pre + '@[' + id + ']' : m; });
  out = out.replace(/(^|[^@\w\[])(?:eq\.?|eqn\.?|equation)\s?\((\d+)\)/gi, (m, pre, n) => { const id = !ext.has('(' + n + ')') && byLabel['(' + n + ')']; return id ? pre + '@[' + id + ']' : m; });
  out = out.replace(/(^|[^@\w\[])§\s?(\d+(?:\.\d+)*)/g, (m, pre, n) => { const id = byLabel['§' + n]; return id ? pre + '@[' + id + ']' : m; });
  return out;
}

// ---------------------------------------------------------------- rendering
function boxHead(b) {
  const K = KINDS[b.kind] || KINDS.rmk; const n = state.nums[b.id] || {};
  if (b.kind === 'proof') {
    const m = (b.title || '').match(/^\s*(?:of\s+)?@\[([^\]]+)\]\s*$/);
    const t = m ? 'Proof of ' + refHtml(m[1]) : 'Proof' + (b.title ? ' (' + inlineHtml(b.title) + ')' : '');
    return '<div class="bh"><span>' + t + '.</span></div>';
  }
  const lab = K.num && n.num != null ? K.label + ' ' + n.num : K.label;
    return '<div class="bh"><span>' + esc(lab) + (b.title ? '' : '.') + '</span>' + (b.title ? '<span class="bt">' + inlineHtml(b.title) + '</span>' : '') + '</div>';
}
function parseTable(src) { return String(src || '').split('\n').map(l => l.trim()).filter(l => l && !/^\|?\s*:?-{2,}/.test(l)).map(l => l.replace(/^\||\|$/g, '').split('|').map(c => c.trim())); }
function rowsOf(b) { if (b.rows && b.rows.length) return b.rows; const r = parseTable(b.text); return r.length ? r : [['', ''], ['', '']]; }
// the languages a code block offers, and what ```name means (user, Nov 14)
const CODE_LANGS = ['python', 'r', 'julia', 'c', 'cpp', 'csharp', 'java', 'kotlin', 'swift', 'go', 'rust', 'javascript', 'typescript', 'html', 'css', 'json', 'yaml', 'sql', 'bash', 'ruby', 'php', 'lua', 'matlab', 'latex', 'markdown', 'text'];
const CODE_ALIAS = { py: 'python', python3: 'python', 'c++': 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', h: 'c', 'c#': 'csharp', cs: 'csharp', js: 'javascript', jsx: 'javascript', node: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', golang: 'go', rs: 'rust', kt: 'kotlin', rb: 'ruby', yml: 'yaml', md: 'markdown', tex: 'latex', jl: 'julia', m: 'matlab', txt: 'text', plain: 'text', plaintext: 'text', xml: 'html' };
function codeLang(x) { x = String(x || '').trim().toLowerCase(); if (!x) return 'python'; return CODE_ALIAS[x] || x; }
function codeHtml(code, lang) { try { if (window.hljs && lang && hljs.getLanguage(lang)) return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value; } catch (e) {} return esc(code); }
function imgSrc(img) { return img.asset ? BLOB(img.asset) : img.data || ''; }
function viewHtml(b) {
  b = frozen(b);
  const n = state.nums[b.id] || {};
  switch (b.type) {
    case 'h1': case 'h2': case 'h3': return (b.text ? '<span class="secn">' + esc(n.num || '') + '</span>' + inlineHtml(b.text) : '<span class="ph">Heading</span>');
    case 'math': return b.text ? '<div class="eq"><div class="eqb">' + km(mathBlockTex(b.text), true) + '</div><div class="eqn">' + esc(n.label || '') + '</div></div>' : '<span class="ph">Equation: LaTeX or short forms, e.g. sum_(i=1)^n x_i = n xbar</span>';
    case 'box': {
      let h = '<div class="bx k-' + esc(b.kind) + (b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.done ? ' answered' : '') + '">' + boxHead(b) +
        '<div class="bb">' + (b.text ? textHtml(b.text) : '<span class="ph">' + (b.kind === 'proof' ? 'Write the proof…' : b.kind === 'sol' ? 'Write your solution…' : b.kind === 'ask' ? 'Your question…' : b.kind === 'fix' ? 'What was wrong, and the fix…' : 'Write the statement…') + '</span>') + (b.kind === 'proof' ? '<span class="qed">∎</span>' : '') + '</div>';
      const ans = b.marks && b.marks.ask && b.marks.ask.note;
      if (b.kind === 'ask' && ans) h += '<div class="bb" style="border-top:1px dashed var(--line)"><b style="font:600 12px var(--f-ui);color:var(--k-ex)">Answer</b> ' + textHtml(ans) + '</div>';
      const cai = b.kind === 'ask' && b.marks && b.marks.ask && b.marks.ask.ai; if (cai) h += '<div class="bb" style="border-top:1px dashed var(--line)"><b style="font:600 12px var(--f-ui);color:var(--accent)">✦ Claude</b> ' + claudeHtml(cai) + '</div>';
      return h + '</div>';
    }
    case 'code': return '<div class="codeb"><div class="lang">' + esc(b.lang || 'text') + ' <button class="lnk muted" data-copycode="1">Copy</button></div><pre><code>' + (b.text ? markCode(codeHtml(b.text, b.lang), b.text, b.hls) : '<span class="ph">Code…</span>') + '</code></pre></div>';
    case 'table': {
      const rows = rowsOf(b);
      if (!rows.some(r => r.some(c => c))) return '<span class="ph">Empty table — click to fill it in</span>';
      return '<div class="tbl"><table><thead><tr>' + rows[0].map(c => '<th>' + (inlineHtml(c) || '\u200b') + '</th>').join('') + '</tr></thead><tbody>' + rows.slice(1).map(r => '<tr>' + r.map(c => '<td>' + (inlineHtml(c) || '\u200b') + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>';
    }
    case 'image': {
      const img = b.img || {};
      if (!img.asset && !img.data) return '<div class="imgph">' + (img.uploading ? 'Uploading…' : 'No image yet — click to choose one, or paste / drop an image') + '</div>';
      return '<figure><img src="' + esc(imgSrc(img)) + '" alt="' + esc(plain(img.cap || 'Figure')) + '" style="width:' + (img.w || 100) + '%">' + '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> ' + (img.cap ? inlineHtml(img.cap) : '') + '</figcaption></figure>';
    }
    case 'ink': {
      const ink = b.ink || {};
      return '<figure class="inkfig"><div class="dwrap">' + Ink.boxHtml(b, 'view') + '<div class="dgrow" title="Drag to make the drawing taller or shorter"></div></div>' + 
        '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> ' + (ink.cap ? inlineHtml(ink.cap) : '') + '</figcaption></figure>';
    }
    case 'page': return '';
    case 'widget': return '<div class="widget"><div class="wh">' + (b.vk === 'deckanim' ? '◇ Animated visual · ' : b.vk ? '◇ Visual · ' : '✦ Interactive · ') + esc((b.ask || '').slice(0, 80)) + '<span class="grow"></span>' + (b.vk ? '' : '<button class="lnk muted" data-wg="regen">Regenerate</button>') + '</div>' + (b.html ? '<iframe sandbox="allow-scripts" title="Interactive explanation" style="height:' + (b.h || 420) + 'px" data-wid="' + esc(b.id) + '"></iframe><div class="wsize" data-wsize="' + esc(b.id) + '" title="Drag to resize · double-click to fit the content again"><span></span></div>' : b.vk ? '' : '<div class="imgph">Building…</div>') + '</div>';
    case 'divider': return '<hr class="div">';
    default: return b.text ? textHtml(b.text) : '<span class="ph">&#8203;</span>';
  }
}
function backlinksHtml(b) {
  const bl = state.backlinks[b.id]; if (!bl || !bl.length || !['box', 'math', 'image', 'ink', 'h1', 'h2', 'h3'].includes(b.type)) return '';
  return '<div class="backl">↳ used in ' + bl.slice(0, 6).map(refHtml).join(' · ') + '</div>';
}
function marksHtml(b) {
  const m = b.marks || {}; const keys = Object.keys(MARKS).filter(k => m[k]);
  return keys.map(k => '<button class="mk m-' + k + (m[k].done ? ' done' : '') + '" data-mk="' + k + '" title="' + esc(MARKS[k].label + (m[k].note ? ': ' + m[k].note : '') + ' — click for options') + '"><i aria-hidden="true">' + esc(MARKS[k].icon) + '</i><span>' + esc(MARKS[k].label) + '</span></button>').join('');
}
function sigOf(b) {
  const refs = refsIn(b).map(r => (state.nums[r] || {}).label).join('|');
  return JSON.stringify([b.type, b.kind, b.text, b.title, b.lang, b.hls, b.img, b.rows, b.ink && b.ink.strokes && b.ink.strokes.length, b.ink && b.ink.shapes && JSON.stringify(b.ink.shapes), b.ink && b.ink.h, b.ink && b.ink.bg, b.ink && b.ink.cap, b.html && b.html.length, b.marks, (state.nums[b.id] || {}).label, refs, (state.backlinks[b.id] || []).map(x => (state.nums[x] || {}).label).join('|')]);
}
function blockEl(b) {
  let el = $('b-' + b.id);
  if (!el) {
    el = document.createElement('div'); el.id = 'b-' + b.id; el.dataset.id = b.id;
    el.innerHTML = '<div class="gut"><button data-g="add" title="Insert a block" aria-label="Insert a block"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 3v10M3 8h10"/></svg></button><button data-g="handle" title="Click for the block menu · drag to move" aria-label="Block menu, drag to move"><svg viewBox="0 0 16 16" fill="currentColor"><circle cx="6" cy="4" r="1.2"/><circle cx="10" cy="4" r="1.2"/><circle cx="6" cy="8" r="1.2"/><circle cx="10" cy="8" r="1.2"/><circle cx="6" cy="12" r="1.2"/><circle cx="10" cy="12" r="1.2"/></svg></button></div>' +
      '<div class="tools"><span class="mks"></span><button class="more" data-g="menu" aria-label="Block menu">⋯</button></div><div class="slot"></div><div class="cmtinline"></div><div class="aislot"></div><div class="xfolds"></div>';
  }
  const hasMarks = b.marks && Object.keys(b.marks).some(k => MARKS[k]);
  el.className = 'blk blk-' + b.type + (state.editing === b.id ? ' editing' : '') + (state.sel.has(b.id) ? ' sel' : '') + (hasMarks ? ' has-marks' : '') + (b.aside ? ' aside' : '') + (viewHidden(b) ? ' hidden-by-view' : '') + Extras.cls(b);
  return el;
}
function viewHidden(b) {
  if (state.view === 'all' || state.editing === b.id) return false;
  if (state.view === 'main') return !!b.aside;
  if (state.view === 'results') return !(/^h[123]$/.test(b.type) || b.type === 'math' || (b.type === 'box' && (RECALL.has(b.kind) || b.kind === 'sum' || b.kind === 'outline' || b.kind === 'fix')));
  if (state.view === 'marked') return !(b.marks && Object.keys(b.marks).some(k => MARKS[k] && !b.marks[k].done)) && !(b.type === 'box' && b.kind === 'ask') && !/\?\?/.test(b.text || '');
  return false;
}
function renderBlock(b) {
  const el = blockEl(b);
  const slot = el.querySelector('.slot');
  el.querySelector('.mks').innerHTML = (b.aside ? '<span class="asidechip" title="Added while reviewing">' + (b.aside.by === 'claude' ? 'Claude aside' : 'Aside') + (b.aside.t ? ' · ' + esc(new Date(b.aside.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })) : '') + '<button class="lnk" data-merge="1" title="Make this part of the main notes">Merge</button></span>' : '') + marksHtml(b);
  if (b.type === 'page') { renderPage(el, b); markRegions(el, b); return el; }
  if (state.editing === b.id) { if (!slot.querySelector('.ed')) { slot.innerHTML = editorHtml(b); wireEditor(el, b); } }
  else {
    const sig = sigOf(b);
    if (slot.dataset.sig !== sig || slot.querySelector('.ed')) { slot.innerHTML = '<div class="view">' + viewHtml(b) + '</div>' + backlinksHtml(b); slot.dataset.sig = sig; afterView(el, b); }
  }
  const ci = el.querySelector('.cmtinline'); if (cmtInlineOn()) setCmtHtml(ci, (b.comments || []).filter(c => !c.resolved || state.showResolved).map(c => cmtCardM(b, c)).join('')); else if (ci.firstChild) setCmtHtml(ci, ''); // perf: the in-text copies only exist while they're shown
  markAnchors(el, b);
  Extras.bar(el, b); Folds.render(el, b);
  return el;
}
function afterView(el, b) {
  if (b.type === 'ink') { const bx = el.querySelector('.drawbox'); if (bx) Ink.paint(bx, Ink.data(b)); }
  if (b.type === 'widget' && b.html) { const f = el.querySelector('iframe'); if (f) f.srcdoc = widgetDoc(b.html, b.id); VLB.mount(el, b); }
  else if (b.type === 'widget' && b.vk) VLB.mount(el, b);
}
const NBSTATS = { renderAll: 0 };
function renderAll() {
  NBSTATS.renderAll++;
  computeNums();
  const host = $('blocks');
  const list = ordered();
  if (!state.docId) { host.innerHTML = '<div class="empty">Choose notes on the left, or start new ones.</div>'; return; }
  if (state.loadedDoc && host.querySelector('.loading')) host.innerHTML = '';
  const want = new Set(list.map(b => 'b-' + b.id));
  for (const ch of [...host.children]) if (!want.has(ch.id)) ch.remove();
  let prev = null; Extras.compute(list); Extras.btn();
  for (const b of list) {
    const el = renderBlock(b);
    if (prev ? prev.nextSibling !== el : host.firstChild !== el) host.insertBefore(el, prev ? prev.nextSibling : host.firstChild);
    prev = el;
  }
  if (state.view !== 'all' && !list.some(b => !viewHidden(b))) { if (!$('viewEmpty')) { const d = document.createElement('div'); d.id = 'viewEmpty'; d.className = 'empty'; host.appendChild(d); } $('viewEmpty').textContent = state.view === 'results' ? 'No definitions, theorems or equations yet.' : 'Nothing is marked in this note.'; }
  else if ($('viewEmpty')) $('viewEmpty').remove();
  pageMarks(); renderSelbar(); renderCmts(); renderSide(); updateDocStat();
  { const z = list[list.length - 1]; $('addEnd').hidden = isInkDoc() || state.view !== 'all' || !!(z && z.type === 'p' && !(z.text || '').trim()); }
  if (state.find.q && !$('findbar').hidden) runFind(true);
  cvWarm();
}
// perf: blocks off screen skip layout (content-visibility) with a guessed height until first drawn. While the page is idle, draw each
// block once, a few at a time, so every block's real height is known: jumps, scrolling and the comment column never shift afterwards
let cvWarmQ = null;
function cvWarm() {
  if (cvWarmQ || !window.CSS || !CSS.supports('content-visibility', 'auto')) return; cvWarmQ = true;
  const idle = f => (window.requestIdleCallback ? requestIdleCallback(f, { timeout: 1500 }) : setTimeout(f, 50));
  const step = () => {
    const todo = [...$('blocks').children].filter(e => !e._cvw && e.classList.contains('blk')).slice(0, 40); if (!todo.length) { cvWarmQ = null; return; }
    todo.forEach(e => { e._cvw = true; e.style.contentVisibility = 'visible'; });
    requestAnimationFrame(() => requestAnimationFrame(() => { todo.forEach(e => { e.style.contentVisibility = ''; }); idle(step); }));
  };
  idle(step);
}
function updateDocStat() {
  const m = state.docs.get(state.docId) || {}, t = new Date(m.created || NaN), out = [];
  if (!isNaN(t)) out.push(new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: t.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }).format(t));
  if (isInkDoc()) { const n = ordered().filter(b => b.type === 'page').length; out.push(n + (n === 1 ? ' page' : ' pages')); }
  $('dstat').textContent = out.join(' · ');
}
// the note a first visit opens with: one line over it that starts your own
function starterBar() {
  const m = state.docs.get(state.docId), el = $('starter'), on = !!(m && m.starter && !lsGet('nb.starterDone')); el.hidden = !on;
  if (on && !el.firstChild) { el.innerHTML = '<span>When you have had a look around, start your own.</span><button class="btn go" data-st="new">New note</button><button class="ib" data-st="x" aria-label="Dismiss" title="Dismiss">✕</button>'; el.onclick = e => { const k = e.target.closest('[data-st]'); if (!k) return; lsSet('nb.starterDone', '1'); starterBar(); if (k.dataset.st === 'new') newDoc(''); }; }
}
// a long title in parts, for showing only (the stored title never changes): "My notes · Lecture 34 — Fri 11/21/25 · Characters; …" is
// { name: 'Lecture 34', topic: 'Characters; …', date: 'Fri 11/21/25', lead: 'My notes', tag: '' }; null when there is nothing to split
const T_LEAD = /^(my (own )?(scribed )?notes|notes|review|lecture notes)$/i, T_NAME = /^(lecture|lec|class|section|recitation|week|chapter|ch|unit|session|seminar|discussion|pset|problem set|homework|hw)\b\.?\s*#?\w*\d/i,
  T_DATE = /^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s*)?(?:\d{1,2}[\/.]\d{1,2}(?:[\/.]\d{2,4})?|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:,?\s*\d{4})?|\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:,?\s*\d{4})?)$/i;
function splitTitle(title) {
  let t = String(title || '').trim(), tag = ''; const c = t.match(/\s*\(((?:test )?copy(?: \d+)?)\)$/i); if (c) { tag = c[1]; t = t.slice(0, c.index); }
  const parts = t.split(/\s+[·—–]\s+/).filter(Boolean); if (parts.length < 2) return tag && t ? { name: t, topic: '', date: '', lead: '', tag } : null;
  let lead = ''; if (T_LEAD.test(parts[0])) lead = parts.shift();
  if (!T_NAME.test(parts[0]) && t.length < 40) return null; // short enough to read whole
  const name = parts.shift(), at = parts.findIndex(x => T_DATE.test(x)), date = at < 0 ? '' : parts.splice(at, 1)[0];
  return { name, topic: parts.join(' · '), date, lead, tag };
}
// the page's own title while it isn't being edited: the name, and the topics in a quiet line under it
function titleShow() {
  const t = $('dtitle'), box = $('dtshow'), sp = document.activeElement === t ? null : splitTitle(t.value);
  box.hidden = !sp; t.classList.toggle('asleep', !!sp); if (!sp) return;
  const m = state.docs.get(state.docId) || {}, d = new Date(m.created || NaN), n = (sp.date.match(/\d+/g) || []).map(Number); // the date is in the line below already, if it is the same day
  const same = !isNaN(d) && n.includes(d.getDate()), sec = (m.section || '').toLowerCase();
  const rest = [sp.lead && sp.lead.toLowerCase() !== sec ? sp.lead : '', same ? '' : sp.date, sp.topic, sp.tag].filter(Boolean).join(' · ');
  box.title = t.value; box.querySelector('b').textContent = sp.name; const s = box.querySelector('span'); s.textContent = rest; s.hidden = !rest;
}
$('dtitle').addEventListener('focus', titleShow); $('dtitle').addEventListener('blur', titleShow);
$('dtshow').addEventListener('click', () => { const g = getSelection(); if (g && !g.isCollapsed && $('dtshow').contains(g.anchorNode)) return; const t = $('dtitle'); t.focus(); t.selectionStart = t.selectionEnd = t.value.length; });
// the top bar names the note only once the page's own title has scrolled away
if (window.IntersectionObserver) new IntersectionObserver(es => { const e = es[es.length - 1]; $('barTitle').classList.toggle('away', !e.isIntersecting); }, { root: $('scroll') }).observe($('dtop'));
// the open note's name in the top bar (the window's title too)
function barTitle() {
  const m = state.docs.get(state.docId), b = $('barTitle'); b.hidden = !m; if (!m) return; const t = m.title || 'Untitled';
  b.querySelector('span').textContent = m.course || ''; b.querySelector('b').textContent = (splitTitle(t) || { name: t }).name; b.title = t; titleShow(); b.setAttribute('aria-label', t + ', go to the top'); document.title = t + ' · Lecture Notebook'; starterBar();
}
$('barTitle').onclick = () => $('scroll').scrollTo({ top: 0, behavior: 'smooth' });
// ---------------------------------------------------------------- editors
function editorHtml(b) {
  b = frozen(b);
  const ta = (ph, cls) => '<textarea data-field="text" rows="1" spellcheck="' + (b.type === 'code' ? 'false' : 'true') + '" placeholder="' + esc(ph) + '" class="' + (cls || 'ip-text') + '">' + esc(b.text || '') + '</textarea>';
  const rt = (ph, cls, field) => '<div class="rt ' + (cls || 'ip-text') + '" contenteditable="true" spellcheck="true" data-field="' + (field || 'text') + '" data-ph="' + esc(ph) + '"' + (field === 'title' ? ' data-single="1"' : '') + '>' + RT.html(field === 'title' ? b.title : b.text) + '</div>';
  const n = state.nums[b.id] || {};
  switch (b.type) {
    case 'h1': case 'h2': case 'h3': return '<div class="ed ip ip-' + b.type + '"><span class="secn">' + esc(n.num || '') + '</span>' + rt('Heading', 'ip-text ip-head') + '</div>';
    case 'math': return '<div class="ed ip ip-math"><div class="eq eqlivew"><div class="eqb eqlive view">' + (b.text ? km(mathBlockTex(b.text), true) : '') + '</div><div class="eqn">' + esc(n.label || '') + '</div></div><textarea data-field="text" data-eq="1" rows="1" spellcheck="false" autocapitalize="off" autocorrect="off" placeholder="LaTeX or short forms, e.g.  P(N_t = k) = e^(-lambda t) (lambda t)^k / k!" class="ip-text ip-mono">' + esc(eqSrcOf(b.text)) + '</textarea><div class="pverr eqerr" role="status"></div></div>';
    case 'box': {
      const K = KINDS[b.kind] || KINDS.rmk;
      const lab = b.kind === 'proof' ? 'Proof' : (K.num ? K.label + ' ' + (n.num || '') : K.label);
            return '<div class="ed ip"><div class="bx k-' + esc(b.kind) + '"><div class="bh"><span>' + esc(lab) + '</span>' + rt(b.kind === 'proof' ? 'of Theorem 3 (optional)' : b.kind === 'read' ? 'Source, page' : 'name (optional)', 'ip-title', 'title') + '</div>' +
        '<div class="bb">' + rt(b.kind === 'ask' ? 'What do you want to ask?' : b.kind === 'proof' ? 'Proof steps… write “by Lemma 2” or use @ to refer back' : b.kind === 'fix' ? 'What was wrong, and the correct version…' : 'Statement… $ starts a formula') + (b.kind === 'proof' ? '<span class="qed" contenteditable="false">∎</span>' : '') + '</div></div></div>';
    }
    case 'code': {
      const langs = CODE_LANGS.includes(b.lang || 'python') ? CODE_LANGS : CODE_LANGS.concat([b.lang]);
      return '<div class="ed ip"><div class="codeb"><div class="lang"><select data-field="lang" aria-label="Language">' + langs.map(l => '<option' + ((b.lang || 'python') === l ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>' + '<div class="codeed"><pre class="codehl" aria-hidden="true"><code>' + markCode(codeHtml(b.text || '', b.lang || 'python'), b.text || '', b.hls) + '\n</code></pre>' + ta('# code', 'ip-text ip-code') + '</div>' + '</div></div>';
    }
    case 'table': {
      const rows = rowsOf(b); const nc = Math.max(...rows.map(r => r.length));
      let h = '<div class="ed ip tedit"><div class="tbl"><table>';
      rows.forEach((r, i) => { h += '<tr>' + Array.from({ length: nc }, (_, j) => '<' + (i === 0 ? 'th' : 'td') + '><input data-cell="' + i + ',' + j + '" value="' + esc(showMath(r[j])) + '" placeholder="' + (i === 0 ? 'Header' : '') + '" aria-label="Row ' + (i + 1) + ' column ' + (j + 1) + '"></' + (i === 0 ? 'th' : 'td') + '>').join('') + '</tr>'; });
      return h + '</table></div><div class="tbar"><button class="btn" data-tb="addrow">+ Row</button><button class="btn" data-tb="addcol">+ Column</button><button class="btn" data-tb="delrow" title="Delete the row you’re in">− Row</button><button class="btn" data-tb="delcol" title="Delete the column you’re in">− Column</button></div></div>';
    }
    case 'image': {
      const img = b.img || {}; const has = img.asset || img.data;
      // laid out exactly like the rendered figure (image, then a centred "Figure n. caption" line); the caption is edited in place
      return '<div class="ed ip"><figure class="edfig"><div class="imgwrap">' + (has ? '<img src="' + esc(imgSrc(img)) + '" alt="" style="width:' + (img.w || 100) + '%">' : '<div class="imgph">' + (img.uploading ? 'Uploading…' : 'No image yet') + '</div>') +
        '<div class="imgbar"><button class="btn" data-img="pick">' + (has ? 'Replace' : 'Choose image') + '</button>' + (has ? '<button class="btn" data-img="crop">Crop</button>' + [35, 50, 75, 100].map(w => '<button class="btn' + ((img.w || 100) === w ? ' on' : '') + '" data-img="w" data-w="' + w + '">' + w + '%</button>').join('') + '<button class="btn" data-img="ocr" title="Claude types out what’s written">Transcribe</button><button class="btn" data-img="diagram" title="Claude redraws it as an editable diagram">Diagram</button>' : '') + '</div></div>' +
        '<figcaption><b>' + esc(n.label || 'Figure') + '.</b> <span class="rt ip-cap" contenteditable="true" spellcheck="true" data-field="cap" data-single="1" data-ph="Caption (math works)">' + RT.html(img.cap || '') + '</span></figcaption></figure></div>';
    }
    case 'ink': return Ink.editorHtml(b);
    case 'widget': return '<div class="ed"><div class="row"><input type="text" data-field="ask" value="' + esc(b.ask || '') + '" placeholder="What should the interactive show?" style="flex:1"><button class="btn go" data-wg="regen">Rebuild</button>' + [320, 420, 560].map(h => '<button class="btn" data-wg="h" data-h="' + h + '">' + h + '</button>').join('') + '</div>' + viewHtml(b) + '</div>';
    case 'divider': return '<div class="ed"><hr class="div"></div>';
    default: return '<div class="ed ip">' + rt(state.asideMode && b.aside && !b.text ? 'Aside — ' + (isMac ? '⌘' : 'Ctrl+') + '↵ for a new aside block' : COARSE.matches ? 'Write here' : 'Write here, or type / for a heading, box or equation') + '</div>';
  }
}
function autoSize(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }
function wireEditor(el, b) {
  el.querySelectorAll('textarea').forEach(autoSize);
  el.querySelectorAll('.rt').forEach(d => RT.attach(d));
  { const f = el.querySelector('[data-eq]'); if (f) f._was = { v: f.value, text: b.text || '' }; }
  if (b.type === 'ink') Ink.wire(el, b.id, 'block');
  if (b.type === 'widget' && b.html) { const f = el.querySelector('iframe'); if (f) f.srcdoc = widgetDoc(b.html, b.id); }
}
function refreshPreview(b) {
  const el = $('b-' + b.id); if (!el) return;
  if (b.type === 'math') { const ev = el.querySelector('.eqlive'), er = el.querySelector('.eqerr'); if (!ev) return;
    ev.innerHTML = b.text ? km(mathBlockTex(b.text), true) : ''; const bad = b.text && String(b.text).startsWith(C.FX) && eqRows(b.text).map(l => readFormula(l).err).find(Boolean); er.textContent = bad ? sayErr(bad) : ''; return; }
}
// blank lines the rendered note doesn't show (at the start/end of a block, or more than one in a row) are dropped,
// so the editor never shows empty lines that make the block grow when you click into it
function tidyBlank(b) {
  if (!b || !['p', 'box'].includes(b.type) || typeof b.text !== 'string') return false;
  const t = b.text.replace(/\r/g, '').replace(/^[ \t\u00a0]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
  if (t === b.text) return false; b.text = t; return true;
}
function startEdit(id, opts) {
  opts = opts || {};
  if (state.editing === id) { focusField(id, opts); return; }
  // keep the spot you clicked exactly where it was on screen (switching to the editor changes heights above and inside the block)
  const sc = $('scroll'); const e0 = $('b-' + id); let anchor = null;
  if (e0 && opts.cy != null) { const r0 = e0.getBoundingClientRect(); anchor = { cy: opts.cy, f: r0.height ? Math.max(0, Math.min(1, (opts.cy - r0.top) / r0.height)) : 0 }; }
  if (state.editing) stopEdit();
  Extras.reveal(id);
  const b = state.blocks.get(id); if (!b) return;
  clearSel();
  if (tidyBlank(b) && !b.id.startsWith('~')) Store.saveBlock(state.docId, b, 0);
  state.editing = id; state.editBefore = snap([id]);
  const el = $('b-' + id); if (el) { const sl = el.querySelector('.slot');
    // the block's real size: not the 80px guess for one that was never drawn, nor the room kept for the block type it just was (both left a gap below it)
    sl.style.minHeight = sl.style.paddingTop = sl.style.paddingBottom = ''; el.style.contentVisibility = 'visible'; setTimeout(() => { el.style.contentVisibility = ''; }, 0);
    // sizes on screen include the page zoom (Aa −/+), CSS sizes don't: convert, or a zoomed page gets a gap below the block you click
    const zk = (el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1) || 1;
    const h0 = sl.getBoundingClientRect().height / zk; const er0 = el.getBoundingClientRect(), so0 = sl.getBoundingClientRect().top - er0.top; sl.innerHTML = ''; renderBlock(b);
    if (!['ink', 'image', 'widget'].includes(b.type) && h0) { sl.style.minHeight = h0 + 'px';
      // the rendered view's outer margins (lists, boxes) don't exist in the editor: pad the editor by the same amount so nothing around it moves
      const dt = (so0 - (sl.getBoundingClientRect().top - el.getBoundingClientRect().top)) / zk; if (dt > 0.3) sl.style.paddingTop = dt + 'px';
      const dh = (er0.height - el.getBoundingClientRect().height) / zk; if (dh > 0.3) sl.style.paddingBottom = dh + 'px'; }
    else if (b.type === 'ink' && h0) { const dh = (er0.height - el.getBoundingClientRect().height) / zk; if (dh > 0.3 && dh < 12) sl.style.paddingBottom = dh + 'px'; } }
  if (el && anchor) {
    const r1 = el.getBoundingClientRect();
    const want = anchor.cy != null ? r1.top + anchor.f * r1.height - anchor.cy : r1.top - anchor.top;
    if (Math.abs(want) > 1) sc.scrollTop += want;
    opts = Object.assign({}, opts, { anchored: true });
  }
  focusField(id, opts);
  drawArrowsFor(id);
}
function focusField(id, opts) {
  const el = $('b-' + id); if (!el) return;
  const f = el.querySelector(opts.field ? '[data-field="' + opts.field + '"],[data-cell="' + opts.field + '"]' : '.rt[data-field="text"],textarea[data-field="text"]') || el.querySelector('.rt, textarea, input[data-field], input[data-cell]');
  const scr = $('scroll'), st0 = scr.scrollTop;
  if (f) {
    f.focus({ preventScroll: true });
    if (opts.anchored && scr.scrollTop !== st0) scr.scrollTop = st0; // some editors (the equation field) scroll themselves into view on focus
    if (opts.anchored) requestAnimationFrame(() => { if (Math.abs(scr.scrollTop - st0) > 2 && state.editing === id) scr.scrollTop = st0; });
    if (opts.caret != null && f.setSelectionRange && f.classList && f.classList.contains('rt')) { try { f.setSelectionRange(opts.caret, opts.caret); } catch (e) {} } // a given spot in the text (merging blocks)
    else if (f.setSelectionRange && f.value !== undefined && !(opts.cy != null && f.classList && f.classList.contains('rt'))) { const p = opts.at === 'start' ? 0 : f.value.length; try { f.setSelectionRange(p, p); } catch (e) {} }
    // put the cursor where you clicked (not at the very end of a long block)
    else if (opts.cy != null && f.classList && f.classList.contains('rt')) { try { const hit0 = opts.noAtom ? null : document.elementFromPoint(opts.cx, opts.cy), at0 = hit0 && hit0.closest && hit0.closest('.matom');
      if (at0 && f.contains(at0)) { const r = document.createRange(); r.setStartAfter(at0); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); RT.openAtom(at0, { x: opts.cx, y: opts.cy }); } else { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(opts.cx, opts.cy) : (document.caretPositionFromPoint ? (p => { if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; })(document.caretPositionFromPoint(opts.cx, opts.cy)) : null); if (cr && f.contains(cr.startContainer) && !(cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom'))) { cr.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(cr); } else { const at = cr && cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom'); const sl = getSelection(); if (at && f.contains(at)) { const r = document.createRange(); r.setStartAfter(at); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); } else if (f.setSelectionRange) { const p = (f.value || '').length; f.setSelectionRange(p, p); } } } } catch (e) {} }
    state.field = f;
  }
  if (opts.anchored) return;
  const r = el.getBoundingClientRect(), s = $('scroll').getBoundingClientRect();
  if (r.bottom < s.top + 40 || r.top > s.bottom - 120) $('scroll').scrollBy({ top: r.top - s.top - 140 });
}
function stopEdit(keepSel) {
  const id = state.editing; if (!id) return;
  const ic = Ink.ctl[id]; if (ic && ic.commitLabel) ic.commitLabel();
  const ed = $('b-' + id); RT.leave(ed); // finish a formula still being typed before the block closes
  state.editing = null; state.field = null; state.lastAuto = null; closePops();
  const b = state.blocks.get(id);
  if (b) {
    if (b.type === 'box' && !b.text && b.kind !== 'proof' && /[^.]\.\s*$/.test(b.title || '')) { b.text = b.title.trim(); b.title = ''; } // a whole sentence written after "def:" is the statement, not a name
    tidyBlank(b);
    if (b.text && /\b(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|conj|claim|problem|prob|figure|fig|eq|eqn|equation)\.?\s?\(?\d/i.test(b.text)) b.text = autoLink(b.text, id);
    if (b.title && /\d/.test(b.title)) b.title = autoLink(b.title.replace(/^\s*of\s+/i, 'of '), id);
    Store.saveBlock(state.docId, b, 0);
    if (state.editBefore) record('edit', state.editBefore, [id]);
    const el = $('b-' + id); if (el) { el.querySelector('.slot').dataset.sig = ''; const sl = el.querySelector('.slot'); sl.style.minHeight = ''; sl.style.paddingTop = ''; sl.style.paddingBottom = ''; sl.style.marginBottom = ''; }
  }
  state.editBefore = null;
  clearArrows();
  if (keepSel && b) { state.sel = new Set([id]); state.selAnchor = id; }
  if (!(b && renderAfterEdit(b))) renderAll();
}
// perf: leaving a block redraws just that block — unless numbering / cross-references changed (then everything, as before)
function renderAfterEdit(b) {
  const el = $('b-' + b.id); if (!el || !el.isConnected || !state.blocks.has(b.id) || state.view !== 'all' || $('viewEmpty') || (state.find.q && !$('findbar').hidden)) return false;
  const was = JSON.stringify([state.nums, state.backlinks]); computeNums();
  if (JSON.stringify([state.nums, state.backlinks]) !== was) return false;
  renderBlock(b); renderSelbar(); renderCmts(); renderSide(); updateDocStat();
  return true;
}

// ---------------------------------------------------------------- block ops
function newBlock(type, extra) {
  const b = Object.assign({ id: uid('b'), type: type, text: '', created: now(), mv: 2 }, extra || {});
  if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); }
  if (b.type === 'code' && !b.lang) b.lang = 'python';
  if (b.type === 'image' && !b.img) b.img = { w: 75 };
  if (b.type === 'table' && !b.rows) b.rows = [['', ''], ['', '']];
  if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: lsGet('nb.inkbg') || 'plain', strokes: [], shapes: [] };
  return b;
}
function posAfter(id) {
  const i = id ? state.order.indexOf(id) : state.order.length - 1;
  const a = i >= 0 ? state.blocks.get(state.order[i]).pos : 0;
  const nx = state.order[i + 1] ? state.blocks.get(state.order[i + 1]).pos : a + 2048;
  if (nx - a < 1e-6) { renumber(); return posAfter(id); }
  return (a + nx) / 2;
}
function renumber() { ordered().forEach((b, k) => { b.pos = (k + 1) * 1024; Store.saveBlock(state.docId, b, 300); }); }
function insertAfter(id, type, extra, edit) {
  if (!state.docId) return null;
  const b = newBlock(type, extra); b.pos = posAfter(id);
  if (state.asideMode && !b.aside) b.aside = { t: now() };
  state.blocks.set(b.id, b); sortOrder();
  record('add block', { [b.id]: null }, [b.id]);
  Extras.fresh.add(b.id);
  Store.saveBlock(state.docId, b, 0);
  renderAll();
  if (edit !== false) {
    if (b.type === 'image' && !(b.img && (b.img.asset || b.img.data))) { state.imgTarget = b.id; $('fileIn').click(); startEdit(b.id); }
    else startEdit(b.id, b.type === 'box' && TITLE_FIRST.has(b.kind) && !b.title && !b.text ? { field: 'title' } : b.type === 'table' ? { field: '0,0' } : {});
  }
  return b;
}
// the empty line that pasted blocks take the place of
function dropBlock(id) { change('paste', [id], () => { state.blocks.delete(id); Store.deleteBlock(state.docId, id); }); sortOrder(); renderAll(); }
function deleteBlocks(ids, label) {
  if (!ids.length) return;
  if (state.editing && ids.includes(state.editing)) { state.editing = null; state.field = null; }
  const prevId = state.order[Math.max(0, state.order.indexOf(ids[0]) - 1)];
  change(label || (ids.length > 1 ? 'delete ' + ids.length + ' blocks' : 'delete block'), ids, () => { for (const id of ids) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); } });
  sortOrder(); clearSel(); renderAll();
  if (label !== 'delete empty block') toast(ids.length > 1 ? ids.length + ' blocks deleted' : 'Block deleted', 'Undo', undo);
  return prevId !== ids[0] ? prevId : null;
}
function moveBlocks(ids, dir) {
  const sorted = state.order.filter(x => ids.includes(x)); if (!sorted.length) return;
  const first = state.order.indexOf(sorted[0]), last = state.order.indexOf(sorted[sorted.length - 1]);
  const j = dir < 0 ? first - 1 : last + 1; if (j < 0 || j >= state.order.length) return;
  const other = state.blocks.get(state.order[j]);
  change('move', sorted.concat([other.id]), () => {
    const sel = sorted.map(x => state.blocks.get(x));
    const ps = sel.map(b => b.pos).concat([other.pos]).sort((a, b) => a - b);
    const seq = dir < 0 ? sel.concat([other]) : [other].concat(sel);
    seq.forEach((b, k) => { b.pos = ps[k]; Store.saveBlock(state.docId, b, 0); });
  });
  sortOrder(); renderAll();
  if (state.editing) focusField(state.editing, {});
}
// ---------------------------------------------------------------- drag ⠿ to move blocks (v165)
let blkDrag = null, blkDragEnd = 0;
function blkDropTargets(d) { return [...$('blocks').children].filter(el => el.classList.contains('blk') && el.dataset.id && !d.set.has(el.dataset.id) && el.offsetParent && el.offsetHeight); }
function blkDragStart(d) {
  if (state.editing) stopEdit();
  d.ids = state.sel.has(d.id) && state.sel.size > 1 ? selIds() : [d.id]; d.set = new Set(d.ids); d.on = true;
  d.ids.forEach(id => { const el = $('b-' + id); if (el) el.classList.add('dragsrc'); });
  document.body.classList.add('blkdragging');
  d.line = document.createElement('div'); d.line.className = 'blkdrop'; d.line.hidden = true; document.body.appendChild(d.line);
  d.tag = document.createElement('div'); d.tag.className = 'blkdragtag'; d.tag.textContent = d.ids.length > 1 ? d.ids.length + ' blocks' : ((state.nums[d.id] || {}).label || 'Move block'); document.body.appendChild(d.tag);
  try { d.h.setPointerCapture(d.pid); } catch (e) {}
  // keep scrolling while the pointer rests near the top / bottom edge
  d.timer = setInterval(() => { const sc = $('scroll'); if (!sc || d.cy == null) return; const r = sc.getBoundingClientRect(), m = 56;
    const v = d.cy < r.top + m ? -Math.ceil((r.top + m - d.cy) / 4) : d.cy > r.bottom - m ? Math.ceil((d.cy - (r.bottom - m)) / 4) : 0;
    if (v) { sc.scrollTop += v; blkDragMove(d); } }, 16);
}
function blkDragMove(d, e) {
  if (e) { d.cx = e.clientX; d.cy = e.clientY; }
  d.tag.style.left = (d.cx + 14) + 'px'; d.tag.style.top = (d.cy + 10) + 'px';
  const els = blkDropTargets(d); if (!els.length) { d.line.hidden = true; d.before = undefined; return; }
  let before = null; for (const el of els) { const r = el.getBoundingClientRect(); if (d.cy < r.top + r.height / 2) { before = el; break; } }
  d.before = before ? before.dataset.id : null; // null = after the last block
  const ref = before || els[els.length - 1], r = ref.getBoundingClientRect(), br = $('blocks').getBoundingClientRect();
  d.line.hidden = false; d.line.style.left = br.left + 'px'; d.line.style.width = br.width + 'px';
  d.line.style.top = Math.round((before ? r.top - 3 : r.bottom + 1)) + 'px';
}
function blkDragFinish(d, commit) {
  clearInterval(d.timer); if (d.line) d.line.remove(); if (d.tag) d.tag.remove();
  document.body.classList.remove('blkdragging'); (d.ids || []).forEach(id => { const el = $('b-' + id); if (el) el.classList.remove('dragsrc'); });
  try { d.h.releasePointerCapture(d.pid); } catch (e) {}
  if (!commit || d.before === undefined) return;
  // the blocks go between the block before the drop point and d.before (in the full order, so hidden blocks keep their place)
  const rest = state.order.filter(id => !d.set.has(id));
  const at = d.before ? rest.indexOf(d.before) : rest.length; if (at < 0) return;
  const newOrder = rest.slice(0, at).concat(d.ids, rest.slice(at));
  if (newOrder.join() === state.order.join()) return; // dropped where they already were
  const prevId = rest[at - 1], nextId = rest[at];
  let a = prevId ? state.blocks.get(prevId).pos : null, b = nextId ? state.blocks.get(nextId).pos : null;
  if (a != null && b != null && (b - a) / (d.ids.length + 1) < 1e-6) { renumber(); a = state.blocks.get(prevId).pos; b = state.blocks.get(nextId).pos; }
  const k = d.ids.length;
  change(k > 1 ? 'move ' + k + ' blocks' : 'move block', d.ids, () => {
    d.ids.forEach((id, i) => { const bl = state.blocks.get(id); if (!bl) return;
      bl.pos = a != null && b != null ? a + (b - a) * (i + 1) / (k + 1) : a != null ? a + 1024 * (i + 1) : b != null ? b - 1024 * (k - i) : 1024 * (i + 1);
      Store.saveBlock(state.docId, bl, 0); });
  });
  sortOrder(); renderAll();
  if (k > 1) setSel(d.ids);
  d.ids.forEach(id => { const el = $('b-' + id); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1400); } });
}
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('#blocks > .blk > .gut [data-g="handle"]'); if (!h || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const id = h.closest('.blk').dataset.id; if (!state.blocks.has(id) || (typeof isInkDoc === 'function' && isInkDoc())) return;
  blkDrag = { id, h, x: e.clientX, y: e.clientY, cx: e.clientX, cy: e.clientY, pid: e.pointerId, on: false };
}, true);
document.addEventListener('pointermove', e => {
  const d = blkDrag; if (!d || e.pointerId !== d.pid) return;
  if (!d.on) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return; blkDragStart(d); }
  e.preventDefault(); blkDragMove(d, e);
}, { capture: true, passive: false });
document.addEventListener('pointerup', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) { blkDragEnd = Date.now(); blkDragFinish(d, true); } }, true);
document.addEventListener('pointercancel', e => { const d = blkDrag; if (!d || e.pointerId !== d.pid) return; blkDrag = null; if (d.on) blkDragFinish(d, false); }, true);
document.addEventListener('keydown', e => { const d = blkDrag; if (d && d.on && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); blkDrag = null; blkDragEnd = Date.now(); blkDragFinish(d, false); } }, true);
// the click that ends a drag doesn't also select the block
document.addEventListener('click', e => { if (Date.now() - blkDragEnd < 400 && e.target.closest && e.target.closest('[data-g="handle"]')) { e.stopPropagation(); e.preventDefault(); } }, true);
function convertBlocks(ids, type) {
  change('turn into', ids, () => {
    for (const id of ids) {
      const b = state.blocks.get(id); if (!b) continue;
      const from = b.type;
      if (type === 'math' && from !== 'math' && b.text) b.text = textToEq(b.text);
      else if (from === 'math' && type !== 'math' && b.text) b.text = eqToText(b.text);
      if (type.startsWith('box:')) { b.type = 'box'; b.kind = type.slice(4); } else { b.type = type; }
      if (b.type === 'code' && !b.lang) b.lang = 'python';
      if (b.type === 'image' && !b.img) b.img = { w: 75 };
      if (b.type === 'table' && !b.rows) b.rows = b.text ? parseTable(b.text) : [['', ''], ['', '']];
      if (b.type === 'ink' && !b.ink) b.ink = { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] };
      b.updated = now(); Store.saveBlock(state.docId, b, 0);
      const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
    }
  });
  const one = ids.length === 1 ? state.blocks.get(ids[0]) : null;
  if (one && state.editing === one.id) { renderAll(); state.editing = null; startEdit(one.id, one.type === 'box' && !one.title && TITLE_FIRST.has(one.kind) ? { field: 'title' } : {}); }
  else renderAll();
  if (one && one.type === 'image' && !(one.img.asset || one.img.data)) { state.imgTarget = one.id; $('fileIn').click(); }
}
// ---------------------------------------------------------------- 💬 a block becomes a comment, and back (v161)
// The block leaves the page and becomes a margin comment on the nearest block above it (or below, if it was first).
// The card keeps the colour and name of the type it was (Theorem, Equation, Code…); "↩ Block" puts it back as it was,
// with any edits made to the comment's text. One undo step either way.
const CMT_FROM_OK = new Set(['p', 'h1', 'h2', 'h3', 'math', 'box', 'code', 'table']);
function canBeComment(id) { const b = state.blocks.get(id); return !!(b && CMT_FROM_OK.has(b.type) && !b.pdf); }
function fromColor(f) {
  const k = f.kind || '';
  if (f.type === 'box') return k === 'def' ? 'var(--k-def)' : /^(thm|prop|lem|cor|conj|claim)$/.test(k) ? 'var(--k-thm)' : k === 'ex' ? 'var(--k-ex)' : k === 'pencil' ? 'var(--k-pencil)'
    : /^(warn|fix)$/.test(k) ? 'var(--k-warn)' : /^(rmk|intu)$/.test(k) ? 'var(--k-rmk)' : k === 'motiv' ? 'var(--k-motiv)' : k === 'ask' ? 'var(--ask)' : k === 'proof' ? 'var(--muted)' : 'var(--accent)';
  return /^h[123]$/.test(f.type) ? 'var(--accent)' : f.type === 'math' ? 'var(--tok-k)' : f.type === 'code' ? 'var(--tok-f)' : f.type === 'table' ? 'var(--tok-n)' : 'var(--muted)';
}
function fromName(f, full) {
  const t = f.type === 'box' ? ((KINDS[f.kind] || {}).label || 'Box') : ((TYPES.find(x => x[0] === f.type) || [])[1] || 'Text');
  if (!full) return t;
  const lab = f.type === 'box' ? (f.label || t) : f.type === 'math' && f.label ? 'Equation ' + f.label : t;
  return lab + (f.title && !lab.includes(f.title) ? ' (' + f.title + ')' : '');
}
const FENCE = '```';
function blockToCmtText(b) {
  if (b.type === 'math') return eqToText(b.text || '');
  if (b.type === 'code') return FENCE + (b.lang || '') + '\n' + (b.text || '') + '\n' + FENCE;
  if (b.type === 'table') return rowsOf(b).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  return b.text || '';
}
function cmtTextToBlock(nb, t) {
  if (nb.type === 'math') nb.text = textToEq(t);
  else if (nb.type === 'code') nb.text = t.replace(/^\s*```[^\n]*\n?/, '').replace(/\n?```\s*$/, '');
  else if (nb.type === 'table') { const r = parseTable(t); if (r.length) { nb.rows = r; nb.text = ''; } }
  else nb.text = t;
}
function blocksToComments(ids) {
  ids = state.order.filter(x => ids.includes(x) && canBeComment(x));
  if (!ids.length) { toast('Text, headings, equations, boxes, code and tables can become comments'); return; }
  const gone = new Set(ids);
  // each block goes to the nearest block above that stays (else the nearest below)
  const plan = ids.map(id => { const i = state.order.indexOf(id); let host = null, below = false;
    for (let j = i - 1; j >= 0 && !host; j--) if (!gone.has(state.order[j])) host = state.order[j];
    if (!host) for (let j = i + 1; j < state.order.length && !host; j++) if (!gone.has(state.order[j])) { host = state.order[j]; below = true; }
    return { id, host, below }; });
  if (plan.some(x => !x.host)) { toast('A comment needs a block to sit next to — add another block first'); return; }
  if (state.editing) stopEdit();
  computeNums();
  const hosts = [...new Set(plan.map(x => x.host))]; const made = [];
  change(ids.length > 1 ? 'turn ' + ids.length + ' blocks into comments' : 'turn into comment', ids.concat(hosts), () => {
    for (const { id, host, below } of plan) {
      const b = state.blocks.get(id), hb = state.blocks.get(host); if (!b || !hb) continue;
      const keep = clone(b); delete keep.comments;
      const text = blockToCmtText(b);
      const c = { id: uid('c'), quote: '', text, who: 'me', created: now(),
        from: { id: b.id, type: b.type, kind: b.kind || null, title: b.title || '', label: (state.nums[id] || {}).label || '', below, text, block: keep } };
      made.push(c.id);
      hb.comments = (hb.comments || []).concat([c], b.comments || []); // the block's own comment threads move with it
      Store.saveBlock(state.docId, hb, 0);
      state.blocks.delete(id); Store.deleteBlock(state.docId, id);
    }
  });
  sortOrder(); clearSel();
  if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
  state.activeCmt = made[0] || null; renderAll();
  toast(ids.length > 1 ? ids.length + ' blocks turned into comments' : 'Turned into a comment — ↩ Block on the card puts it back', 'Undo', undo);
}
function commentToBlock(hb, c) {
  const f = c.from; if (!f || !f.block || !state.blocks.has(hb.id)) return;
  if (state.editing) stopEdit();
  const nb = clone(f.block); nb.id = state.blocks.has(f.id) ? uid('b') : f.id;
  if ((c.text || '') !== (f.text || '')) cmtTextToBlock(nb, c.text || ''); // edited while it was a comment: keep the edits
  // back where it was, if that spot is still next to the same block; else right after (or before) it
  const i = state.order.indexOf(hb.id), prev = state.blocks.get(state.order[i - 1]), next = state.blocks.get(state.order[i + 1]);
  const p0 = f.block.pos;
  if (!f.below) nb.pos = p0 > hb.pos && (!next || p0 < next.pos) ? p0 : posAfter(hb.id);
  else nb.pos = p0 < hb.pos && (!prev || p0 > prev.pos) ? p0 : ((prev ? prev.pos : hb.pos - 2048) + hb.pos) / 2;
  const thread = (c.replies || []).filter(r => r && r.text && !r.pending);
  if (thread.length) nb.comments = [{ id: uid('c'), quote: '', text: '', who: 'me', created: c.created, replies: thread }]; // its replies stay with it
  change('comment back to block', [hb.id], () => {
    hb.comments = (hb.comments || []).filter(x => x.id !== c.id); Store.saveBlock(state.docId, hb, 0);
    state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0);
    return [nb.id];
  });
  if (state.activeCmt === c.id) state.activeCmt = null;
  sortOrder(); renderAll();
  const el = $('b-' + nb.id); if (el) { el.classList.add('flash'); el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); setTimeout(() => el.classList.remove('flash'), 1500); }
  toast('Back in the notes as a ' + fromName(f), 'Undo', undo);
}
function duplicateBlocks(ids) {
  const sorted = state.order.filter(x => ids.includes(x)); let after = sorted[sorted.length - 1]; const made = [];
  for (const id of sorted) { const c = clone(state.blocks.get(id)); delete c.comments; c.id = uid('b'); c.pos = posAfter(after); state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('duplicate', before, made);
  renderAll(); setSel(made);
}

// ---------------------------------------------------------------- block selection
function setSel(ids, anchor) { state.sel = new Set(ids); state.selAnchor = anchor || ids[0] || null; document.querySelectorAll('.blk').forEach(el => el.classList.toggle('sel', state.sel.has(el.dataset.id))); renderSelbar(); }
function clearSel() { if (!state.sel.size) return; state.sel = new Set(); document.querySelectorAll('.blk.sel').forEach(el => el.classList.remove('sel')); renderSelbar(); }
function selIds() { return state.order.filter(id => state.sel.has(id)); }
function renderSelbar() {
  const bar = $('selbar'); const n = state.sel.size;
  if (n < 2 || state.editing) { bar.hidden = true; document.body.classList.remove('hasSelbar'); return; } // one block: its own menu has everything
  bar.hidden = false; document.body.classList.add('hasSelbar');
  bar.innerHTML = '<span class="cnt">' + n + ' blocks</span><button data-s="ask">Ask</button><button data-s="mark">Mark</button><button data-s="turn">Turn into</button><button data-s="copy">Copy</button><button data-s="del">Delete</button><button data-s="more" aria-label="More actions" title="More">⋯</button><button data-s="x" aria-label="Clear selection" title="Clear selection (Esc)">✕</button>';
}
$('selbar').addEventListener('mousedown', e => e.preventDefault());
$('selbar').addEventListener('click', e => {
  const b = e.target.closest('[data-s]'); if (!b) return; const ids = selIds();
  switch (b.dataset.s) {
    case 'ask': askHere(); break;
    case 'turn': openMenu(b, turnItems(ids)); break;
    case 'mark': openMarkMenu(b, ids); break;
    case 'copy': copyBlocks(ids); break;
    case 'del': deleteBlocks(ids); break;
    case 'more': openBlockMenu(ids[0], b); break;
    case 'x': clearSel(); break;
  }
});
function copyBlocks(ids, cut) {
  const blocks = ids.map(id => clone(state.blocks.get(id))); computeNums();
  // the clipboard gets what you see — references as their labels, math as LaTeX, no ==highlight== markup — plus formatted HTML;
  // state.clip keeps the blocks themselves for pasting them back into the notes
  const lab = (v) => String(v || '').replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m), pt = (v) => kmacPlain(lab(v).replace(/==(?:\{[a-z]+\})?([\s\S]*?)==/g, '$1'));
  const pl = [], hs = [];
  for (const b of blocks) {
    const v = $('b-' + b.id) && $('b-' + b.id).querySelector('.view'); let x = null;
    if (v && b.type !== 'code') { const r = document.createRange(); r.selectNodeContents(v); try { x = viewSelCopy(r); } catch (e) { x = null; } }
    if (x && x.plain.trim()) pl.push(x.plain);
    else if (b.type === 'box') pl.push((KINDS[b.kind] ? KINDS[b.kind].label : '') + (b.title ? ' (' + pt(b.title) + ')' : '') + ': ' + pt(b.text));
    else if (b.type === 'table') pl.push(rowsOf(b).map(r => r.map(pt).join('\t')).join('\n'));
    else if (b.type === 'code') pl.push(String(b.text || ''));
    else if (b.text) pl.push(pt(b.text));
    if (v) { const c = v.cloneNode(true); c.querySelectorAll('button,.lang,.mks,.cmtinline,.katex-mathml,input,textarea,canvas').forEach(k => k.remove()); hs.push(b.type === 'code' ? '<pre><code>' + esc(b.text || '') + '</code></pre>' : '<div>' + c.innerHTML + '</div>'); }
  }
  const text = pl.join('\n\n');
  state.clip = { text, blocks };
  // the blocks themselves ride along in the formatted copy, so they paste back as blocks anywhere in the notebook (other notes, tabs, after a reload)
  const tag = '<span data-nbblocks="' + encodeURIComponent(JSON.stringify({ v: 1, blocks: blocks.map(b => { const c = clone(b); delete c.comments; return c; }) })) + '"></span>';
  const msg = (cut ? 'Cut ' : 'Copied ') + ids.length + ' block' + (ids.length > 1 ? 's' : '');
  if (copyNow(text, tag + hs.join(''))) toast(msg); else copyText(text, msg, tag + hs.join(''));
  if (cut) deleteBlocks(ids, 'cut');
}
function pasteCatcher() {
  let pc = document.getElementById('pasteCatcher');
  if (!pc) { pc = document.createElement('div'); pc.id = 'pasteCatcher'; pc.contentEditable = 'true'; pc.tabIndex = -1; pc.setAttribute('aria-hidden', 'true'); pc.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0'; document.body.appendChild(pc);
    pc.addEventListener('blur', () => { pc.textContent = ''; }); pc.addEventListener('input', () => { pc.textContent = ''; }); }
  return pc;
}
// blocks copied in this notebook, from a paste's clipboard (or this page's last copy); null for anything else
function clipBlocks(cd) {
  if (!cd) return null;
  const html = cd.getData('text/html') || ''; const m = html.match(/data-nbblocks="([^"]*)"/);
  if (m) { try { const j = JSON.parse(decodeURIComponent(m[1].replace(/&amp;/g, '&'))); if (j && Array.isArray(j.blocks) && j.blocks.length) return j.blocks; } catch (e) {} }
  const t = cd.getData('text/plain'); if (state.clip && t && RT.clipNorm(t) === RT.clipNorm(state.clip.text)) return state.clip.blocks;
  return null;
}
function pasteBlocks(afterId, list) {
  list = list || (state.clip && state.clip.blocks); if (!list || !list.length) return false;
  let after = afterId || state.order[state.order.length - 1]; const made = [];
  // each block as it was copied (paragraphs are not joined)
  for (const src of list.map(clone)) { const c = clone(src); c.id = uid('b'); c.pos = posAfter(after); delete c.comments; state.blocks.set(c.id, c); sortOrder(); Store.saveBlock(state.docId, c, 0); made.push(c.id); after = c.id; }
  const before = {}; made.forEach(id => before[id] = null); record('paste', before, made); renderAll(); setSel(made); return true;
}

// ---------------------------------------------------------------- docs
function openDoc(id) {
  if (state.docId === id) return;
  if (state.courseDoc) commitCourse();
  Store.flushAll(); stopEdit(); clearSel();
  if (state.unsub) { state.unsub(); state.unsub = null; }
  state.docId = id; state.blocks = new Map(); state.order = []; state.loadedDoc = false; state.undo = []; state.redo = [];
  lsSet('nb.last', id);
  $('blocks').innerHTML = '<div class="loading">Opening…</div>';
  const m = state.docs.get(id) || {};
  $('dtitle').value = m.title || ''; $('dcourse').value = m.course || ''; inkDocBar(); $('dlink').innerHTML = docLinkHtml();
  $('side').classList.remove('open');
  state.unsub = Store.watchBlocks(id, (list, meta) => {
    if (state.docId !== id) return;
    let changed = false;
    for (const d of list) {
      if (!d || !d.id) continue;
      if (meta.changed && !meta.changed.has(d.id) && state.blocks.has(d.id)) continue; // same as the last delivery
      if (d.id === state.editing && meta.changed && state.loadedDoc && state.blocks.has(d.id) && !(d.rv && Store.mine.has(d.rv))) editConflict(d);
      if (Store.timers[id + '/' + d.id] || Store.pending[id + '/' + d.id]) continue; // our own unsaved / in-flight change wins
      if (d.id === state.editing && state.blocks.has(d.id)) { // keep the editor, but take comment changes made elsewhere
        const cur = state.blocks.get(d.id); if (JSON.stringify(cur.comments || []) !== JSON.stringify(d.comments || [])) { cur.comments = JSON.parse(JSON.stringify(d.comments || [])); const el = $('b-' + d.id); if (el) { el.querySelector('.cmtinline').innerHTML = (cur.comments || []).filter(x => !x.resolved || state.showResolved).map(x => cmtCard(cur, x)).join(''); markAnchors(el, cur); } renderCmts(); }
        continue;
      }
      const cur = state.blocks.get(d.id);
      if (!cur || JSON.stringify(clone(cur)) !== JSON.stringify(d)) { state.blocks.set(d.id, JSON.parse(JSON.stringify(d))); changed = true; }
    }
    if (!meta.hasPendingWrites && !meta.fromCache) {
      const ids = new Set(list.map(d => d.id));
      for (const k of [...state.blocks.keys()]) if (!ids.has(k) && !(meta.hold && meta.hold.has(k)) && k !== state.editing && !Store.timers[id + '/' + k] && !(Store.chains[id + '/' + k] && state.blocks.get(k)._fresh)) { state.blocks.delete(k); changed = true; }
    }
    const first = !state.loadedDoc; state.loadedDoc = true;
    if (changed || first) { sortOrder(); renderAll(); }
    if (first && !state.blocks.size && !meta.fromCache && !Object.keys(Store.pending).concat(Object.keys(Store.timers)).some(k => k.startsWith(id + '/'))) { if (isInkDoc(id)) addPage(null, true); else insertAfter(null, 'p'); } // (not while the note's own blocks are still being saved, e.g. just loaded from Drive)
    if (first) { const hash = location.hash.match(/^#b-(.+)$/); if (hash) jumpTo(hash[1], true); maybeDailyVersion(id); }
  });
  renderSide(); Panel.onDocChange(); updateDocStat();
  if (document.body.classList.contains('recallmode')) setNoteView('recall'); // stays in Recall while you step through notes
  const cb0 = $('cflBar'); if (cb0) cb0.remove();
}
// Notes | Recall: the two views of a note (js/recall.js draws the second one)
function setNoteView(v) {
  const on = v === 'recall' && !!state.docId && !isInkDoc(); if (state.editing) stopEdit(); clearSel(); state.noteView = on ? 'recall' : 'notes';
  document.body.classList.toggle('recallmode', on);
  document.querySelectorAll('#viewSeg [data-nv]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.nv === 'recall') === on)));
  if (window.RecallView) { if (on) window.RecallView.show(state.docId); else window.RecallView.hide(); }
  if (!on) layoutCmts();
}
$('viewSeg').addEventListener('click', e => { const b = e.target.closest('[data-nv]'); if (b) setNoteView(b.dataset.nv); });
// the block you're typing in was changed in another tab / on another device: ask which version to keep (instead of silently overwriting theirs)
function editConflict(theirs) {
  const id = theirs.id, cur = state.blocks.get(id); if (!cur) return;
  const body = x => { const o = clone(x) || {}; delete o.comments; delete o.updated; delete o.rv; delete o.qa; return JSON.stringify(o); };
  const before = state.editBefore && state.editBefore[id];
  if (body(theirs) === body(cur) || (before && body(theirs) === body(before))) return;
  let bar = $('cflBar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'cflBar'; bar.className = 'cflbar'; bar.setAttribute('role', 'alert'); document.body.appendChild(bar); bar.addEventListener('mousedown', e => e.preventDefault()); }
  bar._c = { id, doc: state.docId, theirs: JSON.parse(JSON.stringify(theirs)) };
  bar.innerHTML = '<span>This block was just changed on another device or tab.</span><button data-cf="mine">Keep mine</button><button data-cf="theirs">Take theirs</button>';
  bar.onclick = e => {
    const k = e.target.closest('[data-cf]'); if (!k) return; const c = bar._c; bar.remove(); if (c.doc !== state.docId) return;
    const b = state.blocks.get(c.id);
    if (k.dataset.cf === 'mine') { if (b) Store.saveBlock(state.docId, b, 0); return; }
    const key = state.docId + '/' + c.id; clearTimeout(Store.timers[key]); delete Store.timers[key];
    if (state.editing === c.id) { const el = $('b-' + c.id); if (el) RT.closeAllSrc(el, null); state.editing = null; state.field = null; state.editBefore = null; closePops(); clearArrows(); }
    const t = c.theirs; if (b) t.comments = b.comments; state.blocks.set(c.id, t); Store.saveBlock(state.docId, t, 0);
    const el = $('b-' + c.id); if (el) { const sl = el.querySelector('.slot'); if (sl) { sl.dataset.sig = ''; sl.innerHTML = ''; } }
    sortOrder(); renderAll(); toast('Took the other version');
  };
}
async function renameCourse(g, v) {
  const old = g === 'No course' ? '' : g; v = String(v || '').trim(); if (v === old) return;
  const list = [...state.docs.values()].filter(d => (d.course || '') === old);
  list.forEach(d => { d.course = v; }); Store.saveDocs(list);
  if (list.some(d => d.id === state.docId)) $('dcourse').value = v;
  const C = state.closed, nv = v || 'No course';
  for (const k of Object.keys(C)) { if (k === g) { C[nv] = C[k]; delete C[k]; } else if (k.startsWith('§' + g + '/')) { C['§' + nv + k.slice(g.length + 1)] = C[k]; delete C[k]; } }
  lsSet('nb.closed', JSON.stringify(C));
  const ok = Panel.slug(old), nk = Panel.slug(v);
  if (ok !== nk) {
    const merge = (a, b) => { const out = (a || []).slice(); for (const r of b || []) if (!out.some(x => x.id === r.id)) out.push(r); return out; };
    try {
      if (Store.mode === 'db') {
        const od = await Store.db.doc('courses/' + ok).get(); const o = od.exists ? plainData(od) : null;
        if (o) {
          const nd = await Store.db.doc('courses/' + nk).get(); const n = nd.exists ? plainData(nd) : {};
          await Store.db.doc('courses/' + nk).set(Object.assign({}, o, n, { name: v, readings: merge(n.readings, o.readings), updated: now() }));
          try { const a = await Store.db.collection('courses/' + ok + '/ann').get(); for (const x of a.docs) await Store.db.doc('courses/' + nk + '/ann/' + x.id).set(plainData(x)); } catch (e) {}
          await Store.db.doc('courses/' + ok).delete().catch(() => {});
        }
      } else {
        const o = JSON.parse(lsGet('nb.read.' + ok) || 'null');
        if (o) { if (lsSafeSet('nb.read.' + nk, JSON.stringify(merge(JSON.parse(lsGet('nb.read.' + nk) || '[]'), o)))) localStorage.removeItem('nb.read.' + ok); }
        const pre = 'nb.ann.' + ok + '.'; const ks = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(pre)) ks.push(k); }
        for (const k of ks) { const nkk = 'nb.ann.' + nk + '.' + k.slice(pre.length); if (lsGet(nkk) == null && lsSafeSet(nkk, lsGet(k))) localStorage.removeItem(k); }
      }
    } catch (e) { toast('Renamed — but couldn’t move this course’s readings (' + ((e && e.code) || 'offline') + '). Try renaming again.'); }
  }
  SideReads.m.delete(ok); SideReads.m.delete(nk); if (Panel._loaded === ok || Panel._loaded === nk) Panel._loaded = null;
  if (Panel.course != null && Panel.slug(Panel.course) === ok) Panel.course = v;
  renderSide(); Panel.onDocChange();
}
function courseNames() { const s = new Set(); for (const d of state.docs.values()) if (!d.trashed && d.course) s.add(d.course); return [...s].sort(); }
function newDoc(course, opts) {
  opts = opts || {};
  const cur = state.docs.get(state.docId);
  course = course !== undefined ? course : ((cur && cur.course) || '');
  const same = [...state.docs.values()].filter(d => !d.trashed && !d.folder && !d.starter && (d.course || '') === course);
  const top = Math.max(0, ...same.map(d => { const k = /\blecture\s+(\d+)/i.exec(d.title || ''); return k ? +k[1] : 0; }));
  const n = top ? top + 1 : same.length + 1; // after the highest "Lecture N" in this course
  const title = opts.blank ? '' : 'Lecture ' + n;
  const m = { id: uid('d'), title, course, created: now(), updated: now() };
  const sec = opts.section !== undefined ? opts.section : (cur && !cur.trashed && (cur.course || '') === course ? cur.section : ''); if (sec) m.section = sec;
  if (opts.ink) { m.kind = 'ink'; m.bg = lsGet('nb.pagebg') || 'lines'; }
  state.docs.set(m.id, m); Store.saveDoc(m); openDoc(m.id);
  setTimeout(() => { if (opts.blank) $('dtitle').focus(); }, 60);
}
function trashDoc(id) { trashDocs([id]); }
function trashDocs(ids) {
  const ms = ids.map(id => state.docs.get(id)).filter(m => m && !m.trashed); if (!ms.length) return;
  const t = now(), set = new Set(ms.map(m => m.id)); const cur = state.docs.get(state.docId);
  ms.forEach(m => { m.trashed = t; }); Store.saveDocs(ms);
  for (const id of set) state.sideSel.delete(id);
  if (set.has(state.docId)) { const live = liveDocs(); const next = live.find(d => cur && (d.course || '') === (cur.course || '')) || live[0]; if (next) openDoc(next.id); else newDoc(cur ? cur.course || '' : ''); }
  renderSide();
  toast(ms.length > 1 ? 'Moved ' + ms.length + ' notes to Trash' : 'Moved “' + (ms[0].title || 'Untitled') + '” to Trash', 'Undo', () => {
    const back = [...set].map(id => state.docs.get(id)).filter(Boolean); back.forEach(m => { delete m.trashed; }); Store.saveDocs(back); renderSide();
  });
}
function restoreDoc(id) { const m = state.docs.get(id); if (!m) return; delete m.trashed; Store.saveDoc(m); renderSide(); toast('Restored “' + (m.title || 'Untitled') + '”'); }
// notes being deleted forever stay out of the list until it's done: the deletion removes the note's blocks first and its entry last,
// and any save meanwhile redraws the list from storage (user, Nov 14: "empty trash, and then quickly the trash will be filled by
// some lecture"). One cut short (the tab closed) is finished at the next start.
const PURGING = new Set((() => { try { return JSON.parse(lsGet('nb.purging') || '[]'); } catch (e) { return []; } })());
function savePurging() { lsSet('nb.purging', JSON.stringify([...PURGING])); }
async function purgeDoc(id, tries) {
  PURGING.add(id); savePurging(); if (state.docs.delete(id)) renderSide();
  try { await Store.purgeDoc(id); PURGING.delete(id); savePurging(); }
  catch (e) { if ((tries || 0) < 5) setTimeout(() => purgeDoc(id, (tries || 0) + 1), 15000 * ((tries || 0) + 1)); else setSave('warn', 'Couldn’t finish deleting a note (' + ((e && e.code) || 'offline') + ')'); }
}
// empty courses and sections (user, Nov 14: making a course or section shouldn't make a lecture): a hidden "folder" entry in the
// notes list (no blocks, never opened), so renaming a course or section, moving, backups and other devices carry it like a note
function folderDocs() { return [...state.docs.values()].filter(d => d.folder && !d.trashed); }
function sectionNames(course) { return [...new Set([...state.docs.values()].filter(d => !d.trashed && (d.course || '') === course && d.section).map(d => d.section))].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })); }
function makeFolder(course, section) {
  course = String(course || '').trim(); section = String(section || '').trim(); const g = course || 'No course';
  const exists = section ? sectionNames(course).includes(section) : courseNames().includes(course);
  if (!exists) { const m = { id: uid('f'), folder: true, title: '', course, created: now(), updated: now() }; if (section) m.section = section; state.docs.set(m.id, m); Store.saveDoc(m); }
  state.closed[g] = false; if (section) state.closed['§' + g + '/' + section] = false; lsSet('nb.closed', JSON.stringify(state.closed));
  renderSide();
  if (exists) toast(section ? 'Section “' + section + '” is already there' : course + ' is already there'); const g1 = $('sideBody').querySelector('.folder[data-course="' + CSS.escape(g) + '"]'); if (g1) g1.scrollIntoView({ block: 'nearest' });
}
function dropFolders(course, section) { // section undefined: the whole course
  folderDocs().filter(d => (d.course || '') === course && (section === undefined || (d.section || '') === section)).forEach(d => purgeDoc(d.id));
}
// where a new note goes: the course and section of the note you're in
function newTarget() {
  const cur = state.docs.get(state.docId); return cur && !cur.trashed && !cur.folder ? { course: cur.course || '', section: cur.section || '' } : { course: '', section: '' };
}
function liveDocs() { return [...state.docs.values()].filter(d => !d.trashed && !d.folder).sort((a, b) => (b.updated || '').localeCompare(a.updated || '')); }
function moveDocToCourse(id, course, section) { const m = state.docs.get(id); if (!m) return; m.course = course; if (section) m.section = section; else delete m.section; Store.saveDoc(m); if (id === state.docId) $('dcourse').value = course; renderSide(); Panel.onDocChange(); }
async function duplicateDoc(id) {
  const m = state.docs.get(id); if (!m) return;
  const blocks = await Store.blocksOf(id);
  const n = Object.assign(clone(m), { id: uid('d'), title: 'Copy of ' + (m.title || 'Untitled'), created: now(), updated: now() }); delete n.trashed; delete n.example; delete n.starter; delete n.typed; delete n.from;
  state.docs.set(n.id, n); Store.saveDoc(n);
  if (Store.mode === 'db') for (const b of blocks) Store.saveBlock(n.id, b, 0); // (in this browser the whole set is written once, below)
  if (Store.mode !== 'db') { Store.local.docs[n.id].blocks = Object.fromEntries(blocks.map(b => [b.id, b])); Store.persist(); }
  else await Promise.all(blocks.map(b => Store.chains[n.id + '/' + b.id]).filter(Boolean)); // open it once its blocks are stored
  for (const [k, v] of Object.entries(await StudyDB.all(id))) StudyDB.put(n.id, k, v); // its Recall sheet and visuals come along
  openDoc(n.id); renderSide(); toast('Duplicated — you’re in the copy');
}
// the title wraps instead of being cut off: one-line textarea that grows (field-sizing:content; height fallback for browsers without it); never holds a newline
{ const t = $('dtitle'); const fit = CSS.supports('field-sizing', 'content') ? () => {} : () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
  const d = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value'); Object.defineProperty(t, 'value', { configurable: true, get() { return d.get.call(this); }, set(v) { d.set.call(this, String(v == null ? '' : v).replace(/\s*\n\s*/g, ' ')); fit(); titleShow(); } });
  t.addEventListener('input', () => { if (/\n/.test(t.value)) { const p = t.selectionStart; t.value = t.value; t.selectionStart = t.selectionEnd = Math.min(p, t.value.length); } fit(); });
  if (window.ResizeObserver) { let w = 0; new ResizeObserver(() => { if (t.clientWidth !== w) { w = t.clientWidth; fit(); } }).observe(t); } }
$('dtitle').addEventListener('input', () => { const m = state.docs.get(state.docId); if (!m) return; m.title = $('dtitle').value; m.updated = now(); clearTimeout(state.titleT); state.titleT = setTimeout(() => Store.saveDoc(m), 600); renderSide(); });
function commitCourse() {
  clearTimeout(state.courseT); const id = state.courseDoc; state.courseDoc = null; const m = id && state.docs.get(id); if (!m) return;
  const v = $('dcourse').value.trim(); if ((m.course || '') === v) return;
  m.course = v; Store.saveDoc(m); renderSide(); Panel.onDocChange();
}
$('dcourse').addEventListener('input', () => { state.courseDoc = state.docId; clearTimeout(state.courseT); state.courseT = setTimeout(() => { if (document.activeElement !== $('dcourse')) commitCourse(); else state.courseT = setTimeout(commitCourse, 2500); }, 1500); });
$('dcourse').addEventListener('change', commitCourse); $('dcourse').addEventListener('blur', commitCourse);
$('dcourse').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); commitCourse(); } });
$('dtitle').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); const f = state.order[0]; if (f) startEdit(f, { at: 'start' }); else insertAfter(null, 'p'); } });

// ---------------------------------------------------------------- the list of notes, outline, marks, search, support blocks: js/organize.js
const { hash, renderSide, SideReads, sideReadingMenu, fmtShort, fmtDate, markState, markItems, openMarkMenu, openMarkChip, Extras, Folds } = window.NBOrganize({
  esc, now, uid, plainData, isMac, lsGet, lsSet,
  C, KINDS, MARKS, state, ordered, plain, rowsOf, splitTitle, selSource, isInkDoc,
  Store, setSave, change, undo,
  km, claudeHtml, inlineHtml, renderBlock, renderAll, viewHidden, barTitle, hlKeepText, wrapQuote,
  openDoc, newDoc, importTex, duplicateDoc, convertInkDoc, trashDoc, trashDocs, restoreDoc, purgeDoc, liveDocs, moveDocToCourse, courseNames, sectionNames, renameCourse, makeFolder, folderDocs, dropFolders, newTarget,
  jumpTo, openFind, openMenu, toast, stopEdit, insertAfter, selIds, setCmtsHidden, refreshCmtCards, askMark,
  get SideNote() { return SideNote; },   get Panel() { return Panel; },   convertReading: (r) => convertReading(r)
});

// ---------------------------------------------------------------- comments (with Claude replies)
const cmtDrafts = {}, pendingReps = {}; // unsent words / answers being written, by comment
const freshCmts = new Set(); // comments just made (not yet saved): only these are discarded by Cancel / Esc
// older notes stored a failed answer as the error text itself
const SAMPLE_ERRS = new Set(['Couldn’t reach Claude.', 'Claude wasn’t allowed to answer in this view.', 'Too many requests — try again in a moment.']);
// words still being written: what is there, minus an unfinished trailing $…$ (it would show as raw LaTeX, then jump)
function openMathCut(t) { t = String(t || ''); const ds = []; for (let i = 0; i < t.length; i++) { if (t[i] === '\\') { i++; continue; } if (t[i] === '$') ds.push(i); } return (ds.length % 2 ? t.slice(0, ds[ds.length - 1]) : t).replace(/\s+$/, ''); }
function repErr(r) { return r.err || (r.who === 'claude' && SAMPLE_ERRS.has(String(r.text || '').trim()) ? r.text : ''); }
function cmtCard(b, c) { return Ask.card(b, c); } // (js/ask.js)
// redraws keep your place: the box you were typing in, its words and caret
function keepFocus(fn) {
  const a = document.activeElement, card = a && a.matches && a.matches('.cmt textarea') ? a.closest('.cmt') : null; if (!card) { fn(); return; }
  const kind = ['data-creply', 'data-ctext', 'data-repedit', 'data-ktext'].find(k => a.hasAttribute(k)), s = a.selectionStart, e = a.selectionEnd; fn(); if (a.isConnected) return;
  const t = [...document.querySelectorAll('.cmt[data-cid="' + card.dataset.cid + '"] textarea[' + kind + ']')].find(x => x.offsetParent); if (t) { t.focus({ preventScroll: true }); try { t.setSelectionRange(s, e); } catch (er) {} }
}
// the cards under a block (narrow windows, or with a side panel open)
function inlineCmts(b) { const el = $('b-' + b.id); if (el && b.type !== 'page') setCmtHtml(el.querySelector('.cmtinline'), cmtInlineOn() ? (b.comments || []).filter(c => !c.resolved || state.showResolved).map(c => cmtCardM(b, c)).join('') : ''); return el; }
// perf: a card's HTML (Markdown + KaTeX) is rebuilt only when what it shows changes; threads being edited / answered are always drawn fresh
const CMC = new Map();
function cmtCardM(b, c) {
  if (state.editingCmt === c.id || (state.editingRep && state.editingRep.cid === c.id) || Ask.busy(c)) return cmtCard(b, c);
  const cj = JSON.stringify(c); let refs = ''; if (cj.indexOf('@[') >= 0) cj.replace(/@\[([^\]]+)\]/g, (m, id) => { refs += refHtml(id); return m; });
  const k = [b.id, b.ink && b.ink.src || '', b.text || '', Ask.uiKey(c), cmtDrafts[c.id] || '', new Date().toDateString(), refs, cj].join('\u0001');
  let h = CMC.get(k); if (h != null) return h;
  h = cmtCard(b, c); if (CMC.size > 3000) CMC.clear(); CMC.set(k, h); return h;
}
// the in-text copies of the cards are shown only on narrow screens or next to the side panel; not beside the Ask tab, which lists the threads itself
let cmtInl = null;
// is there room beside the text for an open thread? (the page may move left a little to make it)
const CMW = 300, CMMIN = 256;
function cmtRoom() {
  const sc = $('scroll'), pa = document.querySelector('.sheet .paper'); if (!sc || !pa || !pa.offsetWidth) return null; const w = sc.clientWidth, pw = pa.offsetWidth, pr = parseFloat(getComputedStyle(pa).paddingRight) || 0;
  const left = Math.max(0, (w - pw) / 2), text = left + pw - pr, x = text + 60, move = Math.min(Math.max(0, x + CMW + 14 - w), Math.max(0, left - 12)); return { x: x - left, move, width: Math.min(CMW, w - 14 - (x - move)) };
}
function cmtInlineOn() { if (cmtInl === null) { const bd = document.querySelector('.body'); cmtInl = !document.body.classList.contains('asktab') && (!!(bd && bd.classList.contains('withpanel')) || (r => !!r && r.width < CMMIN)(document.body.classList.contains('inkfull') && innerWidth > 600 ? null : cmtRoom())); } return cmtInl; }
function cmtInlineSync() { const was = cmtInl; cmtInl = null; if (cmtInlineOn() === was || !state.docId) return; for (const b of ordered()) inlineCmts(b); if (cmtInl) { fitCmtUI(); paintCmtHl(); } }
try { let raf = 0; new ResizeObserver(() => { if (raf || !state.docId) return; raf = requestAnimationFrame(() => { raf = 0; layoutCmts(); }); }).observe($('scroll')); const bd = document.querySelector('.body'); if (bd) new MutationObserver(cmtInlineSync).observe(bd, { attributes: true, attributeFilter: ['class'] }); } catch (e) {}
// the replies shown in a thread (same order as their data-rk keys)
function repList(c) { return (c.replies || []).filter(r => !(r.pending && !pendingReps[c.id] && !r.text)); }
function repOf(c, rk) { const l = repList(c); return l.find(r => r.id === rk) || (/^i\d+$/.test(rk) ? l[+rk.slice(1)] : null); }
// the source text of the highlighted pieces (quotes as shown in box, rendered from src), in reading order, so line breaks, bullets, bold and math survive
function hlKeepText(src, box, qs) {
  src = String(src || ''); const norm = q => String(q || '').replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const spanOf = q => {
    if (!box) return null; const L = linearOf(box); const nq = norm(q); const a = L.s.indexOf(nq); if (a < 0 || !nq) return null;
    const A = L.map[a], B = L.map[a + nq.length - 1]; const ua = L.units[A[0]], ub = L.units[B[0]]; const r = document.createRange();
    try { if (ua.k) r.setStartBefore(ua.n); else r.setStart(ua.n, A[1]); if (ub.k) r.setEndAfter(ub.n); else r.setEnd(ub.n, B[1] + 1); } catch (e) { return null; }
    return srcSpanOfText(src, box, r);
  };
  const spans = [], loose = [];
  for (const q of qs) { const sp = spanOf(q); if (sp) spans.push({ s: sp.s, e: sp.e }); else loose.push(q); }
  for (const sp of spans) { const ls = src.lastIndexOf('\n', sp.s - 1) + 1; if (/^\s*(?:[-*•]|\d+[.)])?\s*$/.test(src.slice(ls, sp.s))) sp.s = ls; } // keep a bullet / number marker with its item
  spans.sort((x, y) => x.s - y.s); const m = [];
  for (const sp of spans) { const l = m[m.length - 1]; if (l && sp.s <= l.e) l.e = Math.max(l.e, sp.e); else m.push(Object.assign({}, sp)); }
  let out = ''; m.forEach((sp, i) => { if (i) { const gap = src.slice(m[i - 1].e, sp.s); out += /\n\s*\n/.test(gap) ? '\n\n' : /\n/.test(gap) ? '\n' : ' … '; } out += src.slice(sp.s, sp.e); });
  return (out + (loose.length ? (out ? '\n\n' : '') + loose.join('\n\n') : '')).replace(/^\n+|\s+$/g, '');
}
// ✂ Keep highlights: trim a comment thread down to the parts highlighted in it (in reading order); undoable
function keepHighlights(b, c) {
  const hl = c.hl || []; if (!hl.length) { toast('Highlight the parts to keep first (select words in the comment)'); return; }
  const card = (HlBub.card && HlBub.card.isConnected && HlBub.card.dataset.cid === c.id && HlBub.card) || document.querySelector('#cmtList .cmt[data-cid="' + c.id + '"]') || document.querySelector('.cmt[data-cid="' + c.id + '"]');
  const norm = q => String(q || '').replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const pieces = (r, box) => { const s = box ? linearOf(box).s : ''; return hl.filter(h => (h.r || '') === r).map(h => ({ q: h.q, col: h.col || 'yellow', at: s ? s.indexOf(norm(h.q)) : 0 })).sort((x, y) => x.at - y.at)
    .filter((x, i, a) => !a.some((o, j) => j !== i && o.q.length > x.q.length && o.q.includes(x.q))); };
  const before = { text: c.text, replies: JSON.parse(JSON.stringify(c.replies || [])), hl: JSON.parse(JSON.stringify(hl)) };
  const assemble = (src, ps, box) => hlKeepText(src, box, ps.map(p => p.q));
  const newHl = []; // the kept pieces stay highlighted in their colours
  const doIt = () => {
  const mb = card && card.querySelector('.cb'); const mp = pieces('', mb); if (mp.length) c.text = assemble(c.text || '', mp, mb); mp.forEach(x => newHl.push({ q: x.q, col: x.col, r: '' }));
  const keep = [];
  repList(c).forEach((r, ri) => { const rk = r.id || 'i' + ri;
    if (r.who !== 'claude') { const nid = r.id || uid('r'); keep.push(Object.assign({}, r, { id: nid })); hl.filter(h => (h.r || '') === rk).forEach(h => newHl.push({ q: h.q, col: h.col || 'yellow', r: nid })); return; } // their own replies stay whole
    const box = card && card.querySelector('.rep[data-rk="' + rk + '"] .rb'); const ps = pieces(rk, box);
    if (ps.length) { const nid = r.id || uid('r'); keep.push(Object.assign({}, r, { id: nid, text: assemble(r.text || '', ps, box), kept: true })); ps.forEach(x => newHl.push({ q: x.q, col: x.col, r: nid })); } });
  c.replies = keep; c.hl = newHl; };
  if (b.pdf || !state.blocks.has(b.id)) doIt(); else change('keep highlights', [b.id], doIt);
  saveCmtOwner(b); refreshCmtCards(b);
  toast('Kept only the highlighted parts', 'Undo', () => { const bb = b.pdf ? b : state.blocks.get(b.id); const cc = bb && (bb.comments || []).find(x => x.id === c.id); b = bb; if (!cc) return; cc.text = before.text; cc.replies = before.replies; cc.hl = before.hl; saveCmtOwner(b); refreshCmtCards(b); });
}
// hide / show all comments (cards, the column and the underlines); remembered
function setCmtsHidden(on) {
  document.body.classList.toggle('nocmts', !!on); lsSet('nb.hideCmts', on ? '1' : ''); updCmtTog();
  document.querySelectorAll('#inkdocbar [data-pa="cmts"]').forEach(x => x.setAttribute('aria-pressed', String(!on)));
  setTimeout(() => { if (typeof TZ !== 'undefined') TZ.refit(); if (typeof PZ !== 'undefined' && PZ.full) { PZ.layout(); PZ.repaint(); } layoutCmts(); }, 30);
}
// how many comments wait behind “Show comments”; the line under the title says so while they are hidden
function cmtCount(resolved) { let n = 0; for (const b of ordered()) for (const c of (b.comments || [])) if (!!c.resolved === !!resolved) n++; return n; }
function updCmtTog() {
  const n = document.body.classList.contains('nocmts') ? cmtCount() : 0, sb = $('showCmts'); sb.hidden = !n; sb.textContent = 'Show ' + n + (n === 1 ? ' comment' : ' comments');
}
$('showCmts').onclick = () => setCmtsHidden(false);
if (lsGet('nb.hideCmts') === '1') document.body.classList.add('nocmts');
// re-underline the other blocks a cross-block comment covers
function remarkSpan(c, host) { for (const x of (c && c.span) || []) { if (x.b === host) continue; const el = $('b-' + x.b), bb = state.blocks.get(x.b); if (el && bb) markAnchors(el, bb); } }
// ---- one small mark at the line of a commented block; its thread opens on a click, one at a time
const cmtOpen = () => state.activeCmt || state.editingCmt || null;
const CMK_SVG = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true"><path d="M3.6 2.8h8.8a1.6 1.6 0 0 1 1.6 1.6v5a1.6 1.6 0 0 1-1.6 1.6H8.2L5 13.6V11H3.6A1.6 1.6 0 0 1 2 9.4v-5a1.6 1.6 0 0 1 1.6-1.6z"/></svg>';
const cmtWords = c => { const t = String(c.text || (c.lost ? 'Lost here' : '') || c.quote || ((c.replies || []).find(r => r && r.text) || {}).text || 'Area of the drawing').replace(/\s+/g, ' ').trim(); if (t.length < 100) return t; let k = t.lastIndexOf(' ', 100); if ((t.slice(0, k).match(/\$/g) || []).length % 2) k = t.indexOf('$', k) + 1 || t.length; return t.slice(0, k) + '…'; };
function paintCmtMarks(items) {
  const per = new Map(); for (const { b, c } of items) { if (!per.has(b.id)) per.set(b.id, []); per.get(b.id).push(c); }
  document.querySelectorAll('#blocks .cmk').forEach(x => { if (!per.has(x.dataset.cb)) x.remove(); });
  for (const [id, cs] of per) { const el = $('b-' + id); if (!el) continue; let k = el.querySelector(':scope>.cmk');
    if (!k) { k = document.createElement('button'); k.type = 'button'; k.className = 'cmk'; k.dataset.cb = id; el.appendChild(k); }
    const n = cs.length, sig = [n, cs[0].id, cmtWords(cs[0]), cs.some(c => c.lost), cs.some(c => Ask.busy(c))].join('|'); if (k.dataset.sig === sig) continue; k.dataset.sig = sig; k.dataset.cid = cs[0].id;
    k.classList.toggle('lost', cs.some(c => c.lost)); k.classList.toggle('busy', cs.some(c => Ask.busy(c)));
    k.setAttribute('aria-label', (n > 1 ? n + ' comments: ' : 'Comment: ') + cmtWords(cs[0])); k.innerHTML = CMK_SVG + (n > 1 ? '<b>' + n + '</b>' : '') + '<span class="cmpv" aria-hidden="true"></span>'; }
}
const blockCmts = bid => { const b = state.blocks.get(bid); return ((b && b.comments) || []).filter(c => !c.resolved || state.showResolved); };
function cmkPreview(e) { const k = e.target.closest && e.target.closest('.cmk'); if (!k) return; const v = k.querySelector('.cmpv'); if (v && !v.firstChild) { const c = blockCmts(k.dataset.cb).find(x => x.id === k.dataset.cid); if (c) v.innerHTML = inlineHtml(cmtWords(c)); } }
document.addEventListener('mouseover', cmkPreview); document.addEventListener('focusin', cmkPreview);
['pointerdown', 'mousedown'].forEach(t => document.addEventListener(t, e => { if (e.target.closest && e.target.closest('.cmk')) e.stopPropagation(); }, true));
const shownCmt = cid => [...document.querySelectorAll('.cmt[data-cid="' + CSS.escape(cid) + '"]')].find(x => x.offsetParent);
function openCmt(cid, kbd) { selectCmt(cid); const c = shownCmt(cid); if (!c) return; if (kbd) { c.tabIndex = -1; c.focus({ preventScroll: true }); } if (cmtInlineOn() || kbd || document.body.classList.contains('asktab')) c.scrollIntoView({ block: 'nearest' }); }
function closeCmt(kbd) { const h = document.querySelector('.cmt.sel'), bid = h && h.dataset.cb; if (state.editingCmt && !state.activeCmt) return; selectCmt(null); if (kbd && bid) { const k = document.querySelector('#b-' + CSS.escape(bid) + '>.cmk'); if (k) k.focus({ preventScroll: true }); } }
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || e.defaultPrevented || !state.activeCmt || state.editingCmt || state.editing || document.querySelector('.menu,.pop,.modal,.keepbox')) return; closeCmt(!!(e.target.closest && e.target.closest('.cmt,.cmk'))); });
// the head of an open card: which of the block's comments this is, the next one, and Close
function cmtNav(card) {
  const l = blockCmts(card.dataset.cb), i = l.findIndex(c => c.id === card.dataset.cid), sig = i + '/' + l.length; let n = card.querySelector(':scope>.cnav'); if (n && n.dataset.sig === sig) return;
  if (!n) { n = document.createElement('div'); n.className = 'cnav'; card.prepend(n); } n.dataset.sig = sig;
  n.innerHTML = (l.length > 1 && i >= 0 ? '<button data-cnav="' + esc(l[(i + l.length - 1) % l.length].id) + '" aria-label="Previous comment here">‹</button><span>' + (i + 1) + ' of ' + l.length + '</span><button data-cnav="' + esc(l[(i + 1) % l.length].id) + '" aria-label="Next comment here">›</button>' : '') + '<i></i><button data-cnav="" aria-label="Close comment" title="Close (Esc)">✕</button>';
}
function renderCmts() {
  const host = $('cmtList'); const items = [];
  for (const b of ordered()) for (const c of (b.comments || [])) if ((!c.resolved || state.showResolved) && !viewHidden(b) && !Extras.shut(b)) items.push({ b, c });
  let drawn; keepFocus(() => { drawn = setCmtHtml(host, items.map(({ b, c }) => cmtCardM(b, c)).join('')); Ask.paintTab(); });
  updCmtTog(); paintCmtMarks(items);
  layoutCmts();
  if (state.editingCmt) { const f = document.activeElement; if (!(f && f.matches && f.matches('.cmt textarea') && f.closest('.cmt').dataset.cid === state.editingCmt)) { const ta = [...document.querySelectorAll('.cmt.active textarea[data-ctext]')].find(x => x.offsetParent); if (ta && (drawn || !f || f === document.body)) ta.focus({ preventScroll: true }); } }
}
// a redraw that changes nothing leaves the cards alone while you select (or are about to select) words in them, so the selection survives
// (Nov 12: clicking out of a block you were typing in redraws everything 150 ms later, which used to wipe a selection being made in a comment)
let cmtPress = null;
document.addEventListener('pointerdown', e => { cmtPress = e.target.closest && !e.target.closest('textarea,input,button,select,label') ? e.target.closest('.cmt') : null; }, true);
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { setTimeout(() => { cmtPress = null; }, 0); }, true));
function setCmtHtml(host, html) {
  if (host._cmtHtml === html && host.firstChild && host._cmtFirst === host.firstChild) {
    if (cmtPress && host.contains(cmtPress)) return false;
    const s = getSelection(); if (s && !s.isCollapsed && s.rangeCount && host.contains(s.anchorNode) && host.contains(s.focusNode)) return false;
    return false; // perf: nothing changed — keep the cards (and their scroll, highlights, sizes) as they are
  }
  host.innerHTML = html; host._cmtHtml = html; host._cmtFirst = host.firstChild; if (host.matches('#cmtList,.cmtinline')) host.querySelectorAll('.cmt').forEach(x => { if (x.dataset.cid === cmtOpen()) { x.classList.add('sel'); cmtNav(x); } }); return true;
}
function fitCmtUI(root) {
  (root || document).querySelectorAll('.cmt textarea[data-ctext]').forEach(t => { if (!t._fit) { t._fit = 1; t.style.height = 'auto'; t.style.height = Math.min(320, Math.max(52, t.scrollHeight + 2)) + 'px'; } });
  (root || document).querySelectorAll('.cmt textarea[data-creply]').forEach(t => { if (t.value && !t._fit && t.offsetParent) { t._fit = 1; t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; } });
}
function layoutCmts() {
  cmtInlineSync();
  const open = cmtOpen(); document.querySelectorAll('.cmt').forEach(card => { const on = card.dataset.cid === open; card.classList.toggle('sel', on); if (on && card.closest('#cmtList,.cmtinline')) cmtNav(card); });
  const host = $('cmtList'), col = $('cmts'), pa = document.querySelector('.sheet .paper'); const full = document.body.classList.contains('inkfull');
  const cards = [...host.querySelectorAll('.cmt.sel')].filter(c => $('b-' + c.dataset.cb)); const beside = cards.length > 0 && !cmtInlineOn(); // only the open thread is laid out
  document.body.classList.toggle('cmtopen', beside); const room = beside && !full ? cmtRoom() : null;
  pa.style.left = room && room.move ? -room.move + 'px' : ''; if (room) { col.style.left = ($('scroll').clientWidth - pa.offsetWidth) / 2 - room.move + room.x + 'px'; col.style.width = room.width + 'px'; } else col.style.left = col.style.width = '';
  fitCmtUI(); paintCmtHl();
  const base = host.getBoundingClientRect().top; const top = [], hs = [];
  cards.forEach((card, i) => { const bel = $('b-' + card.dataset.cb), an = bel.querySelector('.cmta[data-cid="' + card.dataset.cid + '"]'); top[i] = Math.max(document.body.classList.contains('inkdoc') ? -1e9 : 0, (an || bel).getBoundingClientRect().top - base - 8); hs[i] = card.offsetHeight; });
  placeCmtMarks();
  let end = 0; cards.forEach((c, i) => { c.style.top = top[i] + 'px'; end = Math.max(end, top[i] + hs[i] + 8); });
  if (document.body.classList.contains('inkdoc')) inkCmtRoom(host, base, end); else { host.style.height = end + 'px'; if ($('blocks').style.paddingBottom) $('blocks').style.paddingBottom = ''; }
  document.querySelectorAll('.cmta').forEach(x => x.classList.toggle('sel', x.dataset.cid === open));
}
// each mark sits at the first commented line of its block (read every place first, then write)
function placeCmtMarks() {
  const ks = [...document.querySelectorAll('#blocks .cmk')], at = ks.map(k => { const bel = k.parentNode, br = bel.getBoundingClientRect(); let y = null; for (const a of bel.querySelectorAll('.cmta')) { if (a.dataset.cb && a.dataset.cb !== k.dataset.cb) continue; const r = a.getClientRects()[0]; if (r) { y = r.top - br.top + Math.min(r.height, 28) / 2 - 11; break; } }
    if (y == null) { const v = bel.querySelector('.view'); y = v ? v.getBoundingClientRect().top - br.top + 2 : 2; } if (y < 20 && bel.querySelector('.mk')) y = 22; return Math.max(0, Math.round(y)); });
  const open = cmtOpen(); ks.forEach((k, i) => { k.style.top = at[i] + 'px'; k.setAttribute('aria-expanded', String(!!open && blockCmts(k.dataset.cb).some(c => c.id === open))); });
}
// perf: a block drawn for the first time (content-visibility) gets its real height, moving the comments below it: re-place the cards once per frame
let cvRaf = 0; $('blocks').addEventListener('contentvisibilityautostatechange', () => { if (cvRaf || !$('cmtList').firstElementChild) return; cvRaf = requestAnimationFrame(() => { cvRaf = 0; layoutCmts(); }); }, true);
// handwritten notes scroll inside their own page viewport: the margin cards follow it and are clipped at its edge (not at a page),
// and the pages get extra room at the end so a long card next to the last page can still be scrolled fully into view
function inkCmtRoom(host, base, end) {
  host.style.height = ''; const bl = $('blocks'); const cur = parseFloat(bl.style.paddingBottom) || 0;
  const contentEnd = bl.getBoundingClientRect().top - base + bl.scrollHeight - cur - bl.scrollTop;
  const need = end > contentEnd ? Math.ceil(end - contentEnd) + 24 : 0;
  if (Math.abs(need - cur) > 2) bl.style.paddingBottom = need ? need + 'px' : '';
}
function selectCmt(cid, fromCard) {
  if (state.activeCmt === cid) return; state.activeCmt = cid || null; Ask.paintTab(); layoutCmts();
  const sel = getSelection(); const selecting = sel && !sel.isCollapsed; // don't yank the page while you're selecting text in a comment
  if (cid && fromCard && !selecting) { const an = document.querySelector('.blk .cmta[data-cid="' + cid + '"]'); if (an) an.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }
}
document.addEventListener('click', e => {
  const t = e.target; if (!t.closest) return;
  const mk = t.closest('.cmk'), nv = t.closest('[data-cnav]'), kbd = e.detail === 0;
  if (mk) { e.preventDefault(); e.stopPropagation(); if (state.editing) stopEdit(true); if (document.querySelector('.menu,.pop')) closePops(); const l = blockCmts(mk.dataset.cb); if (l.some(c => c.id === cmtOpen())) closeCmt(); else if (l[0]) openCmt(l[0].id, kbd); return; }
  if (nv) { e.preventDefault(); e.stopPropagation(); if (nv.dataset.cnav) openCmt(nv.dataset.cnav, true); else { if (state.editingCmt) { const x = nv.closest('.cmt').querySelector('[data-c="cancel"]'); if (x) x.click(); } closeCmt(kbd); } return; }
  const an = t.closest('.blk .cmta');
  if (an) { if (state.activeCmt !== an.dataset.cid && !(getSelection && !getSelection().isCollapsed)) { e.stopPropagation(); e.preventDefault(); selectCmt(an.dataset.cid); } return; }
  const card = t.closest('.cmt'); if (card) { selectCmt(card.dataset.cid, !t.closest('button,input,textarea,label,a')); return; }
  if (state.activeCmt && !t.closest('.menu,.pop,.modal,.fmtbar,.toast,.arow,.keepbox')) selectCmt(null);
}, true);
function addComment(bid, quote, text, who, span) {
  const b = state.blocks.get(bid); if (!b) return;
  if (document.body.classList.contains('nocmts')) setCmtsHidden(false);
  const c = { id: uid('c'), quote: (quote || '').slice(0, 4000), text: text || '', who: who || 'me', created: now() };
  if (span && span.length > 1) { c.span = span.map(x => ({ b: x.b, q: String(x.q).slice(0, 4000) })); setTimeout(() => remarkSpan(c, bid), 0); }
  b.comments = (b.comments || []).concat([c]); Store.saveBlock(state.docId, b, 0);
  if (!text) { state.editingCmt = c.id; freshCmts.add(c.id); }
  state.activeCmt = c.id;
  refreshCmtCards(b);
}
// a comment on a visual can change it: the visual is redrawn, and the thread says so
async function reviseVisual(b, c, words) {
  const el = $('b-' + b.id), v = el && el.querySelector('.vlslot') && el.querySelector('.vlslot')._vl, docId = state.docId; if (!v) { toast('Open the visual first'); return; }
  toast('Changing the visual…'); const r = await v.revise(false, words); const bb = r && state.docId === docId && state.blocks.get(b.id), cc = bb && (bb.comments || []).find(x => x.id === c.id); if (!cc) return;
  cc.replies = (cc.replies || []).concat([{ id: uid('r'), who: 'me', text: 'Changed the visual (version ' + r.from + ' to ' + r.n + '): ' + r.change, t: now() }]); Store.saveBlock(docId, bb, 0); refreshCmtCards(bb);
}
document.addEventListener('click', e => {
  const card = e.target.closest('.cmt'); if (!card) return;
  const act = e.target.closest('[data-c]'); if (!act) return;
  const b = state.blocks.get(card.dataset.cb); if (!b) return;
  const c = (b.comments || []).find(x => x.id === card.dataset.cid); if (!c) return;
  const k = act.dataset.c; if (/^(edit|redit|reply|revise|save|saveask)$/.test(k)) freezeMath(c); const T = Ask.onBlock(b.id, c.id);
  if (Ask.act(k, T, act, card)) return;
  if (k === 'keephl') { keepHighlights(b, c); return; }
  if (k === 'toblock') { commentToBlock(b, c); return; }
  if (k === 'edit') { state.editingCmt = c.id; state.editingRep = null; }
  if (k === 'redit' || k === 'rsave' || k === 'rcancel' || k === 'rdel') {
    const rk = act.dataset.rk; const r = repOf(c, rk); if (!r) return;
    if (k === 'redit') { state.editingRep = { cid: c.id, rk }; state.editingCmt = null; }
    if (k === 'rsave') { const ta = card.querySelector('.rep[data-rk="' + rk + '"] textarea[data-repedit]'); const v = ta ? markMath(ta.value.trim(), r.text) : r.text;
      if (v) { if (v !== r.text) { r.text = v; r.edited = now(); } } else c.replies = c.replies.filter(x => x !== r);
      state.editingRep = null; delete cmtDrafts['r:' + c.id + ':' + rk]; Store.saveBlock(state.docId, b, 0); }
    if (k === 'rcancel') { state.editingRep = null; delete cmtDrafts['r:' + c.id + ':' + rk]; }
    if (k === 'rdel') { const at = c.replies.indexOf(r); if (r.who === 'claude') delete (c.replies[at - 1] || c).ask; /* (the question no longer waits for an answer) */ c.replies = c.replies.filter(x => x !== r); if (state.editingRep && state.editingRep.cid === c.id) state.editingRep = null; Store.saveBlock(state.docId, b, 0);
      toast('Reply deleted', 'Undo', () => { const cc = (b.comments || []).find(x => x.id === c.id); if (!cc) return; cc.replies = (cc.replies || []).slice(); cc.replies.splice(Math.min(at, cc.replies.length), 0, r); Store.saveBlock(state.docId, b, 0); refreshCmtCards(b); }); }
    refreshCmtCards(b);
    if (k === 'redit') { const ta = [...document.querySelectorAll('.cmt[data-cid="' + c.id + '"] textarea[data-repedit]')].find(x => x.offsetParent); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.style.height = Math.min(320, Math.max(52, ta.scrollHeight + 2)) + 'px'; } }
    return;
  }
  if (k === 'save' || k === 'saveask' || k === 'cancel' || k === 'edit') delete cmtDrafts['e:' + c.id];
  // a comment with nothing in it (no words, no quote, no area, no replies) is dropped; anything else is kept
  const empty = x => !x.text && !x.quote && !x.region && !x.ask && !x.lost && !(x.replies || []).length;
  if (k === 'save' || k === 'saveask') { const ta = card.querySelector('textarea[data-ctext]'); c.text = ta ? markMath(ta.value.trim(), c.text) : c.text; state.editingCmt = null; freshCmts.delete(c.id); if (k === 'save' && empty(c)) b.comments = b.comments.filter(x => x !== c); Store.saveBlock(state.docId, b, 0); if (k === 'saveask') { Ask.askIn(T, ''); return; } }
  // Cancel only throws away a comment you just started (never an existing thread, even one with no words of its own)
  if (k === 'cancel') { state.editingCmt = null; if (freshCmts.has(c.id) && !c.text && !c.lost && !(c.replies || []).length && !pendingReps[c.id]) { b.comments = b.comments.filter(x => x !== c); Store.saveBlock(state.docId, b, 0); } freshCmts.delete(c.id); }
  if (k === 'resolve') { const bid = b.id, cid = c.id, was = !!c.resolved; c.resolved = !was; Store.saveBlock(state.docId, b, 0);
    if (!was) toast(c.lost ? 'Done with that one' : 'Resolved', 'Undo', () => { const bb = state.blocks.get(bid); const cc = bb && (bb.comments || []).find(x => x.id === cid); if (!cc) return; cc.resolved = false; Store.saveBlock(state.docId, bb, 0); refreshCmtCards(bb); updCmtTog(); }); }
  if (k === 'del') { const bid = b.id, at = b.comments.indexOf(c); b.comments = b.comments.filter(x => x !== c); freshCmts.delete(c.id); if (state.editingCmt === c.id) state.editingCmt = null; Store.saveBlock(state.docId, b, 0);
    toast('Comment deleted', 'Undo', () => { const bb = state.blocks.get(bid); if (!bb || (bb.comments || []).some(x => x.id === c.id)) return; bb.comments = (bb.comments || []).slice(); bb.comments.splice(Math.min(at, bb.comments.length), 0, c); Store.saveBlock(state.docId, bb, 0); refreshCmtCards(bb); if (c.span) remarkSpan(c, bid); }); }
  if (k === 'reply' || k === 'revise') {
    const inp = card.querySelector('[data-creply]'); const v = markMath(inp.value.trim()); if (!v) { inp.focus(); return; }
    delete cmtDrafts[c.id]; document.querySelectorAll('.cmt[data-cid="' + c.id + '"] textarea[data-creply]').forEach(x => { x.value = ''; x.style.height = ''; });
    c.replies = (c.replies || []).concat([{ id: uid('r'), who: 'me', text: v, t: now() }]); Store.saveBlock(state.docId, b, 0); if (k === 'revise') reviseVisual(b, c, v);
  }
  refreshCmtCards(b);
  if (c.span) remarkSpan(c, b.id);
  renderCmts();
});
document.addEventListener('keydown', e => {
  const re = e.target.closest && e.target.closest('.cmt textarea[data-repedit]');
  if (re) { const rk = re.closest('.rep').dataset.rk, cardEl = re.closest('.cmt');
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); cardEl.querySelector('[data-c="rsave"][data-rk="' + rk + '"]').click(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cardEl.querySelector('[data-c="rcancel"][data-rk="' + rk + '"]').click(); }
    return; }
  // the reply box and the comment editor are handled below (Enter sends: a reply, or a question in a thread with answers; ⌘/Ctrl+Enter always asks)
});

// ---------------------------------------------------------------- refs: jump, preview, arrows
function jumpTo(id, instant) {
  const el = $('b-' + id); if (!el) return;
  if (document.body.classList.contains('recallmode')) setNoteView('notes');
  Extras.reveal(id);
  if (el.classList.contains('hidden-by-view')) setView('all');
  const sc = $('scroll');
  state.back.push(sc.scrollTop); showBack();
  const r = el.getBoundingClientRect(), s = sc.getBoundingClientRect();
  sc.scrollTo({ top: sc.scrollTop + r.top - s.top - s.height / 3, behavior: instant ? 'auto' : 'smooth' });
  el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
}
function showBack() {
  let b = document.querySelector('.backbtn');
  if (!state.back.length) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('button'); b.className = 'backbtn'; document.body.appendChild(b); b.onclick = () => { const y = state.back.pop(); $('scroll').scrollTo({ top: y, behavior: 'smooth' }); showBack(); }; }
  b.textContent = '↩ Back to where you were';
  clearTimeout(state.backT); state.backT = setTimeout(() => { state.back = []; showBack(); }, 20000);
}
let prevEl = null;
function showPreview(a, part) { // part: only this much of the block, already typeset
  hidePreview();
  const id = a.dataset.ref; const t = state.blocks.get(id); if (!t) return;
  const tel = $('b-' + id); const sc = $('scroll').getBoundingClientRect();
  if (tel && !tel.classList.contains('hidden-by-view')) { const r = tel.getBoundingClientRect(); if (r.bottom > sc.top + 20 && r.top < sc.bottom - 20) { drawArrow(a, tel); return; } }
  prevEl = document.createElement('div'); prevEl.className = 'preview';
  prevEl.innerHTML = '<div class="ptag">' + esc((state.nums[id] || {}).label || 'In your notes') + ' — click to jump</div><div class="view">' + (part || viewHtml(t)) + '</div>';
  document.body.appendChild(prevEl);
  const r = a.getBoundingClientRect();
  let y = r.bottom + 8; if (y + prevEl.offsetHeight > window.innerHeight - 10) y = r.top - prevEl.offsetHeight - 8;
  prevEl.style.left = Math.max(12, Math.min(window.innerWidth - prevEl.offsetWidth - 12, r.left - 40)) + 'px'; prevEl.style.top = Math.max(8, y) + 'px';
  const bx = prevEl.querySelector('.drawbox'); if (bx) Ink.paint(bx, t.ink || {});
  // you can move into the preview to scroll it; leaving it (or clicking it) closes it
  const pe = prevEl;
  pe.addEventListener('mouseenter', () => clearTimeout(prevHideT));
  pe.addEventListener('mouseleave', () => { if (prevEl === pe) hidePreview(); });
  pe.addEventListener('click', e => { if (e.target.closest('a,button,input')) return; hidePreview(); jumpTo(id); });
}
let prevHideT = 0;
function hidePreviewSoon() { clearTimeout(prevHideT); prevHideT = setTimeout(hidePreview, 350); }
function hidePreview() { clearTimeout(prevHideT); if (prevEl) { prevEl.remove(); prevEl = null; } }
function clearArrows() { $('arrowg').innerHTML = ''; }
function drawArrow(chip, target, k, keep) {
  const g = $('arrowg'); if (!keep) g.innerHTML = '';
  const z = typeof TZ !== 'undefined' && !isInkDoc() ? TZ.z : 1; g.setAttribute('transform', z !== 1 ? 'scale(' + (1 / z) + ')' : ''); // page zoom: measure on screen, draw in page units
  const P = $('paper').getBoundingClientRect(), B = $('blocks').getBoundingClientRect();
  const a = chip.getBoundingClientRect(), t = target.getBoundingClientRect();
  const xL = B.left - P.left - 8; const y1 = a.top - P.top + a.height / 2, y2 = t.top - P.top + 14;
  const gx = xL - 22 - (k || 0) * 9; const NS = 'http://www.w3.org/2000/svg';
  const rect = document.createElementNS(NS, 'rect'); rect.setAttribute('class', 'tgt'); rect.setAttribute('x', t.left - P.left - 4); rect.setAttribute('y', t.top - P.top - 2); rect.setAttribute('width', t.width + 8); rect.setAttribute('height', Math.min(t.height + 4, 420)); rect.setAttribute('rx', 6);
  const u = document.createElementNS(NS, 'rect'); u.setAttribute('x', a.left - P.left - 2); u.setAttribute('y', a.top - P.top - 1); u.setAttribute('width', a.width + 4); u.setAttribute('height', a.height + 2); u.setAttribute('rx', 4); u.setAttribute('class', 'tgt');
  const path = document.createElementNS(NS, 'path'); const r = Math.min(14, Math.abs(y2 - y1) / 2); const dir = y2 < y1 ? -1 : 1;
  path.setAttribute('d', 'M' + xL + ',' + y1 + ' H' + (gx + r) + ' Q' + gx + ',' + y1 + ' ' + gx + ',' + (y1 + dir * r) + ' V' + (y2 - dir * r) + ' Q' + gx + ',' + y2 + ' ' + (gx + r) + ',' + y2 + ' H' + (xL + 2));
  path.setAttribute('marker-end', 'url(#ah)');
  const dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', xL); dot.setAttribute('cy', y1); dot.setAttribute('r', 2.6); dot.setAttribute('style', 'fill:var(--accent)');
  g.appendChild(rect); g.appendChild(u); g.appendChild(path); g.appendChild(dot);
}
function drawArrowsFor(id) {
  clearArrows();
  const el = $('b-' + id); if (!el) return;
  const sc = $('scroll').getBoundingClientRect(); let k = 0;
  el.querySelectorAll('.view a.ref[data-ref]').forEach(a => {
    const t = $('b-' + a.dataset.ref); if (!t || t === el || t.classList.contains('hidden-by-view')) return;
    const r = t.getBoundingClientRect(); if (r.bottom < sc.top || r.top > sc.bottom) return;
    drawArrow(a, t, k++, true);
  });
}

// ---------------------------------------------------------------- comment anchors: underline the commented text in the view
// a quote taken while editing still has the note's markup (*bold*, _italic_, ==highlight==); drop it outside math so it matches the rendered text
function stripMarks(q) { return String(q || '').split(/(\$[^$]*\$)/).map((p, i) => i % 2 ? p : p.replace(/==\{[a-z]+\}|==/g, '').replace(/\*/g, '').replace(/(^|\s)_|_(?=\s|$|[.,;:!?)])/g, '$1')).join(''); }
function markAnchors(el, b) {
  if (el) paintCmtHl(el);
  if (el && b && b.ink) markRegions(el, b);
  const slot = el && el.querySelector('.slot'); if (!slot) return;
  const view = slot.querySelector('.view');
  slot.querySelectorAll('.cmta:not(.cbox)').forEach(s => s.replaceWith(...s.childNodes));
  if (!view || state.editing === b.id) return;
  // this block's own comments, plus comments made on another block whose selection ran into this one (c.span)
  const live = c => c.quote && (!c.resolved || state.showResolved);
  const part = (c, id) => { const p = (c.span || []).find(x => x.b === id); return p ? p.q : ''; };
  const cs = (b.comments || []).filter(live).map(c => c.span ? Object.assign(Object.create(c), { quote: part(c, b.id) }) : c).filter(c => c.quote);
  for (const hb of state.blocks.values()) if (hb.id !== b.id) for (const c of (hb.comments || [])) if (c.span && live(c)) { const q = part(c, b.id); if (q) cs.push(Object.assign(Object.create(c), { quote: q, __host: hb.id })); }
  if (!cs.length) return;
  view.normalize();
  // linear text: text nodes as-is, each KaTeX formula as $tex$ (same scheme as selSource)
  const units = []; const walk = n => {
    for (const ch of [...n.childNodes]) {
      if (ch.nodeType === 3) units.push({ n: ch, t: ch.nodeValue });
      else if (ch.nodeType === 1) {
        if (ch.classList.contains('katex')) { const a = ch.querySelector('annotation'); units.push({ n: ch, t: '$' + (a ? a.textContent.trim() : ch.textContent) + '$', k: 1 }); }
        else if (!ch.matches('button,.drawbox,svg,canvas,script,style,.katex-mathml')) walk(ch);
      }
    }
  };
  walk(view);
  let s = ''; const map = []; let sp = true;
  units.forEach((u, ui) => { for (let i = 0; i < u.t.length; i++) { const c = u.t[i]; if (c === '​' || c === '﻿') continue; if (/\s/.test(c)) { if (sp) continue; s += ' '; map.push([ui, i]); sp = true; } else { s += c; map.push([ui, i]); sp = false; } } });
  const norm = q => stripMarks(q).replace(/[\u200b\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const jobs = [];
  for (const c of cs) {
    const q = norm(c.quote); let a = q ? s.indexOf(q) : -1, len = q.length;
    if (a < 0 && q.length >= 6) { // the quote runs past this block (or was edited): use its longest start or end that is still here
      const fits = (L, end) => (end ? s.lastIndexOf(q.slice(q.length - L)) : s.indexOf(q.slice(0, L))) >= 0;
      const best = end => { let lo = 0, hi = q.length; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (fits(m, end)) lo = m; else hi = m - 1; } return lo; };
      const L0 = best(false), L1 = best(true);
      if (Math.max(L0, L1) >= Math.min(12, q.length >> 1)) { if (L0 >= L1) { a = s.indexOf(q.slice(0, L0)); len = L0; } else { a = s.lastIndexOf(q.slice(q.length - L1)); len = L1; } }
    }
    if (a < 0) { // fall back to the longest plain-text piece of the quote
      const parts = q.split(/\$[^$]*\$?/).map(x => x.trim()).filter(x => x.length >= 3).sort((x, y) => y.length - x.length);
      for (const p of parts) { a = s.indexOf(p); if (a >= 0) { len = p.length; break; } }
    }
    if (a < 0) continue;
    jobs.push({ c, a: map[a], b: map[a + len - 1] });
  }
  const per = new Map(); // unit index -> [[start, end, comment]]
  for (const j of jobs) for (let ui = j.a[0]; ui <= j.b[0]; ui++) {
    const u = units[ui]; const st = ui === j.a[0] ? j.a[1] : 0, en = ui === j.b[0] ? j.b[1] + 1 : u.t.length;
    if (en > st) { if (!per.has(ui)) per.set(ui, []); per.get(ui).push([u.k ? 0 : st, u.k ? u.t.length : en, j.c]); }
  }
  const mk = (c, kid) => { const w = document.createElement('span'); w.className = 'cmta' + (c.lost ? ' lost' : Ask.isThread(c) ? ' cai' : '') + (c.resolved ? ' res' : ''); w.dataset.cid = c.id; w.dataset.cb = c.__host || b.id; w.appendChild(kid); return w; };
  per.forEach((rs, ui) => {
    const u = units[ui]; if (!u.n.parentNode) return;
    if (u.k) { const ph = document.createComment(''); u.n.replaceWith(ph); let x = u.n; for (const r of rs) x = mk(r[2], x); ph.replaceWith(x); return; }
    const txt = u.n.nodeValue; const cuts = new Set([0, txt.length]); rs.forEach(r => { cuts.add(r[0]); cuts.add(r[1]); });
    const pts = [...cuts].sort((x, y) => x - y); const frag = document.createDocumentFragment();
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1]; let x = document.createTextNode(txt.slice(p0, p1));
      for (const r of rs) if (r[0] <= p0 && r[1] >= p1) x = mk(r[2], x);
      frag.appendChild(x);
    }
    u.n.replaceWith(frag);
  });
}
let hotCid = null;
document.addEventListener('mouseover', e => {
  const a = e.target.closest && e.target.closest('.cmta, .cmt, .cmk'); const hc = (a && a.dataset.cid) || null; if (hc === hotCid && (!hc || a.classList.contains(a.matches('.cmt') ? 'hot' : 'on'))) return; hotCid = hc; // perf: nothing to do while the pointer stays on the same comment (or on none)
  const prev = document.querySelectorAll('.cmta.on, .cmt.hot');
  const cid = a && a.dataset.cid;
  prev.forEach(x => { if (x.dataset.cid !== cid) x.classList.remove('on', 'hot'); });
  if (!cid) return;
  document.querySelectorAll('.cmta[data-cid="' + cid + '"]').forEach(x => x.classList.add('on'));
  document.querySelectorAll('.cmt[data-cid="' + cid + '"]').forEach(x => x.classList.add('hot'));
});

document.addEventListener('keydown', e => {
  const t = e.target; if (!t.matches) return;
  const card = t.closest && t.closest('.cmt'); if (!card) return;
  if (t.matches('textarea[data-creply]') && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); const go = card.querySelector('.cr2 .btn.go'); const btn = e.metaKey || e.ctrlKey ? card.querySelector('[data-c="ask"]') : go; if (btn) btn.click(); }
  if (t.matches('textarea[data-ctext]') && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); const btn = card.querySelector('[data-c="save"]'); if (btn) btn.click(); }
  if (t.matches('textarea[data-ctext],textarea[data-creply]') && e.key === 'Escape') { e.preventDefault(); e.stopPropagation();
    if (t.matches('[data-ctext]')) { const btn = card.querySelector('[data-c="cancel"]'); if (btn) btn.click(); }
    else { const cid = card.dataset.cid; if (Ask.escape(cid)) { const [cb] = cmtOfCard(card); if (cb) refreshCmtCards(cb); return; } delete cmtDrafts[cid]; document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-creply]').forEach(x => { x.value = ''; x.style.height = ''; const cr = x.closest('.creply'); if (cr) cr.classList.remove('has'); }); t.blur(); layoutCmts(); } }
});
document.addEventListener('input', e => { const t = e.target; if (t.matches && t.matches('textarea[data-repedit]')) { cmtDrafts['r:' + t.closest('.cmt').dataset.cid + ':' + t.closest('.rep').dataset.rk] = t.value; return; } if (t.matches && t.matches('textarea[data-creply],textarea[data-ctext]')) { if (t.matches('[data-ctext]')) cmtDrafts['e:' + t.closest('.cmt').dataset.cid] = t.value; if (t.matches('[data-creply]')) { const cid = t.closest('.cmt').dataset.cid; if (t.value) cmtDrafts[cid] = t.value; else delete cmtDrafts[cid]; t.closest('.creply').classList.toggle('has', !!t.value); document.querySelectorAll('.cmt[data-cid="' + cid + '"] textarea[data-creply]').forEach(x => { if (x !== t) x.value = t.value; }); } t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; layoutCmts(); } });

// ---------------------------------------------------------------- selected text → explain / comment
function selQuoteFor(id) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (state.editing === id && f && (RT.is(f) || f.tagName === 'TEXTAREA') && f.selectionEnd > f.selectionStart) return f.value.slice(f.selectionStart, f.selectionEnd).trim();
  const sb = selBlock(window.getSelection()); if (!sb || sb.id !== id) return '';
  return selSource(sb.range).trim();
}
// the format bar: next to the words you select; on a touch screen it sits above the keyboard while you type
const COARSE = matchMedia('(pointer:coarse)');
const SelBub = {
  t: 0,
  soon(ms) { clearTimeout(this.t); this.t = setTimeout(() => this.check(), ms); },
  paint(dock) {
    const el = $('fmtbar'); if (dock === undefined) dock = el.classList.contains('dock');
    const B = (f, h, t, x) => '<button data-f="' + f + '" title="' + t + '" aria-label="' + t.replace(/ \(.*/, '') + '"' + (x || '') + '>' + h + '</button>', on = k => { try { return state.editing && document.queryCommandState(k) ? ' aria-pressed="true"' : ''; } catch (e) { return ''; } };
    const svg = d => '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round">' + d + '</svg>';
    const h = (dock ? B('insert', svg('<path d="M8 3v10M3 8h10"/>'), 'Insert a block') + '<i></i>' : '') +
      B('bold', '<b>B</b>', 'Bold (' + KEY + 'B)', on('bold')) + B('italic', '<em>I</em>', 'Italic (' + KEY + 'I)', on('italic')) + B('hl', '<span class="hlsw" style="background:var(--hl-' + state.hlColor + ')">a</span>', 'Highlight (' + KEY + SHIFT + 'H)') + B('math', '<em class="fx">fx</em>', 'Formula (' + KEY + SHIFT + 'E)') +
      (dock ? B('ul', svg('<path d="M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01"/>'), 'Bulleted list') : '') + '<i></i>' +
      B('comment', svg('<path d="M2.5 3h11v8H8l-3 2.5V11H2.5z"/>'), 'Comment (' + KEY + SHIFT + 'M)') + B('ask', 'Ask', 'Ask about this (' + KEY + 'J)', ' class="txt"') +
      (dock ? '<i></i>' + B('undo', svg('<path d="M5 4 2 7l3 3"/><path d="M2 7h7.5a3.5 3.5 0 0 1 0 7H7"/>'), 'Undo') + B('redo', svg('<path d="m11 4 3 3-3 3"/><path d="M14 7H6.5a3.5 3.5 0 0 0 0 7H9"/>'), 'Redo') : '') + B('more', '⋯', 'More formatting');
    if (el._h !== h) { const x = el.scrollLeft; el.innerHTML = h; el._h = h; el.scrollLeft = x; }
  },
  hide() { $('fmtbar').hidden = true; document.body.classList.remove('fmtdock'); },
  // remember which comment / reply and which words are selected
  capture() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const rng = sel.getRangeAt(0); const ca = rng.commonAncestorContainer; const cae = ca.nodeType === 1 ? ca : ca.parentElement;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const box = (cae && cae.closest('.cmt .cb, .cmt .rb')) || (n && n.closest('.cmt .cb, .cmt .rb'));
    if (!box || !box.contains(sel.focusNode) || !box.contains(sel.anchorNode)) return false;
    const q = selSource(rng).trim(); if (!q) return false;
    this.cid = box.closest('.cmt').dataset.cid; this.rk = box.matches('.rb') ? box.closest('.rep').dataset.rk : ''; this.q = q; this.box = box;
    return true;
  },
  check() {
    const el = $('fmtbar'), f = state.field && document.body.contains(state.field) ? state.field : null, typing = !!(state.editing && f && RT.is(f) && f.contains(document.activeElement));
    if (document.body.classList.contains('pdfpage') || document.querySelector('.modal')) return this.hide();
    const sel = window.getSelection(), some = !!(sel && !sel.isCollapsed && sel.rangeCount);
    if (COARSE.matches && typing) { // docked: always there while you type
      this.paint(true); el.classList.add('dock'); el.hidden = false; document.body.classList.add('fmtdock');
      const vv = window.visualViewport; el.style.left = ''; el.style.top = ''; el.style.bottom = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) + 'px' : ''; return;
    }
    if (!some) return this.hide();
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (!n || n.closest('.cmt,.ai,.drawbox,math-field')) return this.hide();
    const inside = typing && f.contains(sel.anchorNode) && f.contains(sel.focusNode);
    const list = inside ? [state.editing] : selBlocks(sel).filter(x => x.q && state.editing !== x.id);
    if (!list.length || !sel.toString().replace(/[\s\u200b\uFEFF]/g, '')) return this.hide();
    el.classList.remove('dock'); document.body.classList.remove('fmtdock'); this.paint(false); el.hidden = false; el.style.bottom = '';
    const r = sel.getRangeAt(0).getBoundingClientRect(), sc = $('scroll').getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
    if (r.bottom < sc.top || r.top > sc.bottom) { el.hidden = true; return; } // scrolled away
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    const above = r.top - h - 8, below = r.bottom + 8; el.style.top = (COARSE.matches && below + h < innerHeight - 8 ? below : above >= sc.top + 4 ? above : below + h < innerHeight - 8 ? below : sc.top + 8) + 'px'; // (the phone's own copy menu sits above the words)
  }
};
if (window.visualViewport) ['resize', 'scroll'].forEach(k => visualViewport.addEventListener(k, () => { if (!$('fmtbar').hidden) SelBub.soon(30); }));
$('blocks').addEventListener('focusin', () => { if (COARSE.matches) SelBub.soon(30); });
$('blocks').addEventListener('focusout', () => { if (COARSE.matches) SelBub.soon(200); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !state.editing && !$('fmtbar').hidden && !document.querySelector('.menu,.pop,.modal')) { getSelection().removeAllRanges(); SelBub.hide(); } });
document.addEventListener('selectionchange', () => SelBub.soon(160));
document.addEventListener('scroll', e => { if (e.target !== $('fmtbar')) SelBub.soon(60); }, true);

document.addEventListener('mousedown', e => { if (e.target.closest && e.target.closest('.cmt button, .achips button')) e.preventDefault(); }); // (the box you type in keeps the focus, so the card doesn't shrink under the pointer between press and click)

// ---------------------------------------------------------------- your own highlights inside comments and Claude's replies
function linearOf(root) {
  const units = []; const walk = n => { for (const ch of [...n.childNodes]) { if (ch.nodeType === 3) units.push({ n: ch, t: ch.nodeValue }); else if (ch.nodeType === 1) { if (ch.classList.contains('katex')) { const a = ch.querySelector('annotation'); units.push({ n: ch, t: '$' + (a ? a.textContent.trim() : ch.textContent) + '$', k: 1 }); } else if (!ch.matches('button,svg,canvas,script,style,.katex-mathml')) walk(ch); } } };
  walk(root);
  let s = ''; const map = []; let sp = true;
  units.forEach((u, ui) => { for (let i = 0; i < u.t.length; i++) { const c = u.t[i]; if (c === '​' || c === '﻿') continue; if (/\s/.test(c)) { if (sp) continue; s += ' '; map.push([ui, i]); sp = true; } else { s += c; map.push([ui, i]); sp = false; } } });
  return { units, s, map };
}
function wrapQuote(root, quote, mk) {
  const L = linearOf(root); const q = String(quote || '').replace(/[​﻿]/g, '').replace(/\s+/g, ' ').trim(); if (!q) return false;
  const a = L.s.indexOf(q); if (a < 0) return false;
  const A = L.map[a], B = L.map[a + q.length - 1];
  for (let ui = A[0]; ui <= B[0]; ui++) {
    const u = L.units[ui]; if (!u || !u.n.parentNode) continue;
    if (u.k) { const w = mk(); u.n.replaceWith(w); w.appendChild(u.n); continue; }
    const st = ui === A[0] ? A[1] : 0, en = ui === B[0] ? B[1] + 1 : u.n.nodeValue.length; if (en <= st) continue;
    let node = u.n; if (st > 0) node = node.splitText(st); if (en - st < node.nodeValue.length) node.splitText(en - st);
    const w = mk(); node.replaceWith(w); w.appendChild(node);
  }
  return true;
}
function cmtOfCard(card) { if (card && /^pdf:/.test(card.dataset.cb || '')) return typeof Ann !== 'undefined' ? Ann.cmtOf(card.dataset.cid) : [null, null]; // a comment on a PDF reading
  const b = card && state.blocks.get(card.dataset.cb); const c = b && (b.comments || []).find(x => x.id === card.dataset.cid); return [b, c]; }
// save a comment's owner: a block of the notes, or (b.pdf) the reading's comments
function saveCmtOwner(b) { if (b && b.pdf) Ann.save(); else Store.saveBlock(state.docId, b, 0); }
function paintCmtHl(root) {
  (root || document).querySelectorAll('.cmt').forEach(card => {
    const [, c] = cmtOfCard(card); const hl = (c && c.hl) || []; const sig = JSON.stringify(hl);
    if (card._hlsig === sig) return; card._hlsig = sig;
    card.querySelectorAll('mark.chl').forEach(m => m.replaceWith(...m.childNodes));
    card.querySelectorAll('.cb,.rb').forEach(x => x.normalize());
    for (const h of hl) { const box = h.r ? card.querySelector('.rep[data-rk="' + h.r + '"] .rb') : card.querySelector('.cb'); if (box) wrapQuote(box, h.q, () => { const m = document.createElement('mark'); m.className = 'hl chl hl-' + (h.col || 'yellow'); return m; }); }
  });
}
function refreshCmtCards(b) {
  if (b && b.pdf) { Ann.renderCmts(); return; }
  keepFocus(() => { const el = inlineCmts(b); if (el) markAnchors(el, b); renderCmts(); });
}
const HlBub = {
  el: null,
  ensure() {
    if (this.el) return this.el; const d = document.createElement('div'); d.className = 'selbub hlbub'; d.hidden = true;
    d.innerHTML = ['yellow', 'green', 'pink', 'blue'].map(c => '<button data-hc="' + c + '" title="Highlight ' + c + '"><i class="dot hl-' + c + '"></i></button>').join('') + '<button data-hc="clear" title="Remove highlight">✕</button><button data-hc="keep" title="Keep only the highlighted parts of this thread; remove the rest" class="hlkeep">✂ Keep highlights</button>';
    // read the selection the moment the button is pressed (before anything can re-render or clear it)
    d.addEventListener('pointerdown', e => { e.preventDefault(); this.capture(); });
    d.addEventListener('mousedown', e => e.preventDefault());
    d.addEventListener('click', e => {
      const k = e.target.closest('[data-hc]'); if (!k) return;
      try {
        if (!this.cid || !this.q) { toast('Select some words in the comment first'); return this.hide(); }
        const card = (this.card && this.card.isConnected && this.card) || document.querySelector('.cmt[data-cid="' + this.cid + '"]'); const [b, c] = cmtOfCard(card);
        if (!b || !c) { toast('Couldn’t find that comment — try again'); return this.hide(); }
        if (k.dataset.hc === 'keep') { // the current selection counts as highlighted too
          const r = this.rk || ''; if (!(c.hl || []).some(h => (h.r || '') === r && h.q === this.q)) c.hl = (c.hl || []).concat([{ q: this.q, col: state.hlColor || 'yellow', r }]);
          try { getSelection().removeAllRanges(); } catch (er) {} this.hide(); keepHighlights(b, c); return; }
        const r = this.rk || '', q = this.q;
        if (k.dataset.hc === 'clear') c.hl = (c.hl || []).filter(h => !((h.r || '') === r && (h.q.includes(q) || q.includes(h.q))));
        else c.hl = (c.hl || []).filter(h => !((h.r || '') === r && h.q === q)).concat([{ q, col: k.dataset.hc, r }]);
        saveCmtOwner(b);
        try { getSelection().removeAllRanges(); } catch (er) {}
        this.hide(); refreshCmtCards(b);
        const shown = document.querySelector('.cmt[data-cid="' + this.cid + '"] mark.chl');
        if (k.dataset.hc !== 'clear' && !shown) toast('Saved the highlight, but couldn’t place it on the text');
      } catch (er) { toast('Highlight failed: ' + ((er && er.message) || er)); this.hide(); }
    });
    document.body.appendChild(d); return (this.el = d);
  },
  hide() { if (this.el) this.el.hidden = true; },
  // remember which comment / reply and which words are selected
  capture() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const rng = sel.getRangeAt(0); const ca = rng.commonAncestorContainer; const cae = ca.nodeType === 1 ? ca : ca.parentElement;
    const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    const box = (cae && cae.closest('.cmt .cb, .cmt .rb')) || (n && n.closest('.cmt .cb, .cmt .rb'));
    if (!box || !box.contains(sel.focusNode) || !box.contains(sel.anchorNode)) return false;
    const q = selSource(rng).trim(); if (!q) return false;
    this.cid = box.closest('.cmt').dataset.cid; this.rk = box.matches('.rb') ? box.closest('.rep').dataset.rk : ''; this.q = q; this.box = box; this.card = box.closest('.cmt');
    return true;
  },
  check() {
    const sel = window.getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount) return this.hide();
    if (!this.capture()) return this.hide();
    const d = this.ensure(); d.hidden = false;
    const rr = sel.getRangeAt(0).getBoundingClientRect(); const w = d.offsetWidth, h = d.offsetHeight;
    d.style.left = Math.max(8, Math.min(innerWidth - w - 8, rr.left + rr.width / 2 - w / 2)) + 'px';
    d.style.top = (rr.top - h - 8 < 56 ? rr.bottom + 8 : rr.top - h - 8) + 'px';
  }
};
document.addEventListener('selectionchange', () => { clearTimeout(HlBub.t); HlBub.t = setTimeout(() => HlBub.check(), 160); });
document.addEventListener('scroll', () => { clearTimeout(HlBub.t); HlBub.t = setTimeout(() => HlBub.check(), 60); }, true);

// ---------------------------------------------------------------- comments on an area of a drawing / printout page
function onInkRegion(bid, r, more) {
  const b = state.blocks.get(bid); if (!b) return;
  const c = { id: uid('c'), quote: '', region: r, text: '', who: 'me', created: now() };
  if (more && more.length) c.more = more.map(x => ({ b: x.b, region: x.region })); // the rest of the box, on the following page(s)
  b.comments = (b.comments || []).concat([c]); Store.saveBlock(state.docId, b, 0);
  state.editingCmt = c.id; state.activeCmt = c.id;
  refreshCmtCards(b);
}
function markRegions(el, b) {
  if (!el || !b || !b.ink) return;
  const box = el.querySelector('.drawbox'); if (!box) return;
  box.querySelectorAll('.cbox').forEach(x => x.remove());
  document.querySelectorAll('.drawbox .cbox[data-cb="' + b.id + '"]').forEach(x => x.remove()); // this page's comments that run on over later pages
  const put = (bx, ink, c, r, owner, cls) => {
    const W = ink.w || 1000, H = ink.h || 420;
    const d = document.createElement('div'); d.className = 'cmta cbox' + (c.who === 'claude' ? ' cai' : '') + (c.resolved ? ' res' : '') + (state.activeCmt === c.id ? ' sel' : '') + (cls || '');
    d.dataset.cid = c.id; d.dataset.cb = owner;
    d.style.left = (r.x / W * 100) + '%'; d.style.top = (r.y / H * 100) + '%'; d.style.width = (r.w / W * 100) + '%'; d.style.height = (r.h / H * 100) + '%';
    bx.appendChild(d);
  };
  const shown = c => c.region && !(c.resolved && !state.showResolved);
  const pgs = ordered().filter(p => p.type === 'page').map(p => p.id);
  const chain = (owner, more) => { const out = []; let i = pgs.indexOf(owner); for (const m of more || []) { const j = pgs.indexOf(m.b); if (i < 0 || j !== i + 1) break; out.push(m); i = j; } return out; };
  for (const c of b.comments || []) {
    if (!shown(c)) continue; const more = chain(b.id, c.more);
    put(box, b.ink, c, c.region, b.id, more.length ? ' cnext' : '');
    more.forEach((m, i) => { const ob = state.blocks.get(m.b), oe = $('b-' + m.b), obox = oe && oe.querySelector('.drawbox'); if (ob && ob.ink && obox) put(obox, ob.ink, c, m.region, b.id, ' cont' + (i < more.length - 1 ? ' cnext' : '')); });
  }
  // boxes started on an earlier page that run on onto this one
  if (b.type === 'page') for (const p of ordered()) { if (p === b || p.type !== 'page' || !p.comments) continue;
    for (const c of p.comments) if (shown(c) && c.more) { const more = chain(p.id, c.more); more.forEach((m, i) => { if (m.b === b.id) put(box, b.ink, c, m.region, p.id, ' cont' + (i < more.length - 1 ? ' cnext' : '')); }); } }
}
// area comments on handwritten pages: the box you drag can cross page breaks (split into one piece per page it covers)
function inkRegionParts(ctl, m, e) {
  const b = state.blocks.get(ctl.id); if (!b || !b.ink || !ctl.box.isConnected) return null;
  const r0 = ctl.box.getBoundingClientRect(); const k = r0.width / (b.ink.w || 1000); if (!k) return null;
  const ax = r0.left + m[0] * k, ay = r0.top + m[1] * k, bx = e && e.clientX != null ? e.clientX : r0.left + m[2] * k, by = e && e.clientY != null ? e.clientY : r0.top + m[3] * k;
  const L = Math.min(ax, bx), R = Math.max(ax, bx), T = Math.min(ay, by), B = Math.max(ay, by); const out = [];
  for (const p of ordered()) {
    if (p.type !== 'page' || !p.ink) continue; const pe = $('b-' + p.id), db = pe && pe.querySelector('.drawbox'); if (!db) continue;
    const q = db.getBoundingClientRect(); if (q.bottom <= T || q.top >= B || !q.width) continue;
    const kk = q.width / (p.ink.w || 1000), W = p.ink.w || 1000, H = p.ink.h || 1100;
    const x0 = Math.max(0, (L - q.left) / kk), x1 = Math.min(W, (R - q.left) / kk), y0 = Math.max(0, (T - q.top) / kk), y1 = Math.min(H, (B - q.top) / kk);
    if (x1 - x0 < 4 || y1 - y0 < 4) continue;
    out.push({ b: p.id, region: { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } });
  }
  return out;
}
// while dragging an area comment past the page edge: show the whole box, and scroll the pages along when you reach the bottom/top
function inkRegionLive(ctl, e) {
  let ov = document.getElementById('cboxlive');
  if (!ctl) { if (ov) ov.remove(); clearInterval(inkRegionLive.t); inkRegionLive.t = 0; return; }
  const b = state.blocks.get(ctl.id), m = ctl.marquee; if (!b || !b.ink || !m) return;
  const r0 = ctl.box.getBoundingClientRect(); const k = r0.width / (b.ink.w || 1000);
  const ax = r0.left + m[0] * k, ay = r0.top + m[1] * k; const out = e.clientY > r0.bottom || e.clientY < r0.top;
  if (!out) { if (ov) ov.hidden = true; } else {
    if (!ov) { ov = document.createElement('div'); ov.id = 'cboxlive'; document.body.appendChild(ov); } ov.hidden = false;
    Object.assign(ov.style, { left: Math.min(ax, e.clientX) + 'px', top: Math.min(ay, e.clientY) + 'px', width: Math.abs(e.clientX - ax) + 'px', height: Math.abs(e.clientY - ay) + 'px' });
  }
  const sc = $('blocks'), sr = sc.getBoundingClientRect(); const v = e.clientY > Math.min(sr.bottom, window.innerHeight) - 36 ? 14 : e.clientY < sr.top + 36 ? -14 : 0;
  clearInterval(inkRegionLive.t); inkRegionLive.t = 0;
  if (v) { const last = { clientX: e.clientX, clientY: e.clientY }; inkRegionLive.t = setInterval(() => { if (!ctl.marquee) { clearInterval(inkRegionLive.t); return; } const t0 = sc.scrollTop; sc.scrollTop += v; if (sc.scrollTop === t0) return; const p = ctl.box.getBoundingClientRect(); ctl.marquee[2] = (last.clientX - p.left) / k; ctl.marquee[3] = (last.clientY - p.top) / k; ctl.repaintSoon(); inkRegionLive(ctl, last); }, 30); }
}
// what Claude sees for an area comment: that part of the page, with your ink on it
async function regionImages(b, r) {
  try {
    const full = await Ink.png(Ink.data(b), 2); const bmp = await createImageBitmap(full);
    const k = bmp.width / (b.ink.w || 1000); const pad = 12;
    // zoomed crop for detail
    const x = Math.max(0, (r.x - pad) * k), y = Math.max(0, (r.y - pad) * k), w = Math.min(bmp.width - x, (r.w + 2 * pad) * k), h = Math.min(bmp.height - y, (r.h + 2 * pad) * k);
    const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h); cv.getContext('2d').drawImage(bmp, x, y, w, h, 0, 0, cv.width, cv.height);
    const crop = await new Promise(res => cv.toBlob(res, 'image/png'));
    // whole page, smaller, with the boxed area outlined in red
    const S = Math.min(1, 1100 / bmp.width); const pv = document.createElement('canvas'); pv.width = Math.round(bmp.width * S); pv.height = Math.round(bmp.height * S);
    const ctx = pv.getContext('2d'); ctx.drawImage(bmp, 0, 0, pv.width, pv.height);
    const q = k * S; ctx.strokeStyle = '#e0261b'; ctx.lineWidth = Math.max(3, 4 * S * 2); ctx.strokeRect(r.x * q - 4, r.y * q - 4, r.w * q + 8, r.h * q + 8);
    const page = await new Promise(res => pv.toBlob(res, 'image/jpeg', 0.85));
    return { page, crop };
  } catch (e) { return null; }
}

// ---------------------------------------------------------------- block clicks
const blocksEl = $('blocks');
blocksEl.addEventListener('mouseover', e => {
  const a = e.target.closest('a.ref[data-ref]'); if (a) { showPreview(a); return; }
  const blk = e.target.closest('.blk'); if (blk && !state.editing && blk.querySelector('.view a.ref')) drawArrowsFor(blk.dataset.id);
});
blocksEl.addEventListener('mouseout', e => {
  const a = e.target.closest('a.ref'); if (a && !a.contains(e.relatedTarget)) { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('.preview')) clearTimeout(prevHideT); else hidePreviewSoon(); if (!state.editing) clearArrows(); }
  const blk = e.target.closest('.blk'); if (blk && !blk.contains(e.relatedTarget) && !state.editing) clearArrows();
});
window.NBPeek({ root: blocksEl, scroller: $('scroll'), state, plain, showPreview, hidePreview, hidePreviewSoon, clearArrows });
$('scroll').addEventListener('scroll', () => { hidePreview(); if (state.editing) drawArrowsFor(state.editing); else clearArrows(); if (state.ac && state.ac.place) state.ac.place(); else closePops(true); }, { passive: true });
blocksEl.addEventListener('contextmenu', e => {
  const blk = e.target.closest('.blk'); if (!blk || e.target.closest('textarea,input,canvas.inkedit')) return;
  if (e.target.closest('.cmt,.ai')) return; // right-click in a comment or a Claude answer: the browser's own menu (Copy)
  e.preventDefault(); if (!state.sel.has(blk.dataset.id)) setSel([blk.dataset.id]); openBlockMenu(blk.dataset.id, { getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) });
});
blocksEl.addEventListener('click', e => {
  const a = e.target.closest('a.ref'); if (a) { e.preventDefault(); hidePreview(); if (a.dataset.ref) jumpTo(a.dataset.ref); return; }
  const blk = e.target.closest('.blk'); if (!blk) return;
  const id = blk.dataset.id; const b = state.blocks.get(id); if (!b || b.type === 'page') return;
  const tbx = e.target.closest('.tbox'); if (tbx && blk.contains(tbx) && !tbx.closest('.ed')) { // tick / untick a check-off box (the k-th box in the block is the k-th ☐/☑ line)
    const boxes = [...blk.querySelectorAll('.view .tbox')]; const k = boxes.indexOf(tbx); if (k < 0) return; let n = -1;
    const lines = String(b.text || '').split('\n'); const i = lines.findIndex(l => /^[ \t\u00a0]*[☐☑]\s/.test(l) && ++n === k); if (i < 0) return;
    change(lines[i].includes('☐') ? 'tick' : 'untick', [id], () => { lines[i] = lines[i].replace(/[☐☑]/, m => m === '☐' ? '☑' : '☐'); b.text = lines.join('\n'); Store.saveBlock(state.docId, b, 0); });
    renderBlock(b); return;
  }
  const g = e.target.closest('[data-g]');
  if (g) {
    if (g.dataset.g === 'add') { openInsertMenu(g, id); return; }
    if (g.dataset.g === 'menu') { if (state.editing && state.editing !== id) stopEdit(); /* (else leaving that block a moment later would close this menu) */ if (!state.sel.has(id) && state.editing !== id) setSel([id]); openBlockMenu(id, g); return; }
    if (g.dataset.g === 'handle') { if (state.editing) stopEdit(); if (e.shiftKey || e.metaKey || e.ctrlKey) { selectClick(id, e); return; } if (!state.sel.has(id)) setSel([id], id); openBlockMenu(id, g); return; }
  }
  const mk = e.target.closest('.mk[data-mk]'); if (mk && blk.contains(mk) && mk.closest('.tools')) { openMarkChip(mk, id); return; }
  if (e.target.closest('[data-merge]')) { mergeAside([id]); return; }
  const cc = e.target.closest('[data-copycode]'); if (cc) { e.stopPropagation(); copyText(b.text || '', 'Code copied'); return; }
  const im = e.target.closest('[data-img]');
  if (im) { const k = im.dataset.img; if (k === 'pick') { state.imgTarget = id; $('fileIn').click(); } else if (k === 'crop') openCrop(id); else if (k === 'ocr') photoAI(id, 'transcribe'); else if (k === 'diagram') photoAI(id, 'diagram'); else if (k === 'w') { change('resize image', [id], () => { b.img.w = +im.dataset.w; Store.saveBlock(state.docId, b, 0); }); blk.querySelector('.slot').innerHTML = ''; renderBlock(b); } return; }
  const tb = e.target.closest('[data-tb]'); if (tb) { tableAction(b, tb); return; }
  const wg = e.target.closest('[data-wg]'); if (wg) { if (wg.dataset.wg === 'regen') { if (b.vk) VLB.start(id); else buildWidget(id); } else if (wg.dataset.wg === 'h') { b.h = +wg.dataset.h; Store.saveBlock(state.docId, b, 0); blk.querySelector('.slot').innerHTML = ''; renderBlock(b); } return; }
  if (e.target.closest('.drawbox') && e.target.closest('.ed')) return;
  if (e.target.closest('.ed') || e.target.closest('.ai') || e.target.closest('.cmt') || e.target.closest('.tools,.cmk') || e.target.closest('.xfbar,.xfolds,.vlslot')) return;
  if (e.shiftKey || e.metaKey || e.ctrlKey) { if (state.editing) stopEdit(); selectClick(id, e); return; }
  if (window.getSelection && !getSelection().isCollapsed && blk.contains(getSelection().anchorNode)) return;
  if (b.type === 'image' && !(b.img && (b.img.asset || b.img.data))) { state.imgTarget = id; $('fileIn').click(); }
  startEdit(id, { cx: e.clientX, cy: e.clientY });
});
function selectClick(id, e) {
  if (e.shiftKey && state.selAnchor) { const a = state.order.indexOf(state.selAnchor), z = state.order.indexOf(id); const [i, j] = a < z ? [a, z] : [z, a]; setSel(state.order.slice(i, j + 1), state.selAnchor); }
  else if (e.metaKey || e.ctrlKey) { const s = new Set(state.sel); s.has(id) ? s.delete(id) : s.add(id); setSel([...s], id); }
  else setSel([id], id);
}
document.addEventListener('mousedown', e => {
  if (!state.sel.size) return;
  if (e.target.closest('.blk,.selbar,.fmtbar,.menu,.pop,.bar,.modal,.side,.rpanel,.toast')) return;
  clearSel();
});

// ---------------------------------------------------------------- typing in a block
blocksEl.addEventListener('focusin', e => { const f = e.target.closest('[data-field],[data-cell]'); if (f) state.field = f; });
blocksEl.addEventListener('focusout', e => {
  const blk = e.target.closest('.blk'); if (!blk || blk.dataset.id !== state.editing) return;
  setTimeout(() => {
    const ae = document.activeElement;
    if (state.editing !== blk.dataset.id) return;
    if (ae && (blk.contains(ae) || ae.closest('.pop,.menu,.modal,.bar,.cmt,.selbar,.fmtbar,.rpanel'))) return;
    if (document.querySelector('.modal') || state.inkActive) return;
    const eb = state.blocks.get(state.editing); if (eb && eb.type === 'ink') return; // sketches end on Done or a click elsewhere
    const keep = ae && ae.closest('#side') ? [...document.querySelectorAll('.menu[data-side]')] : []; // a ⋯ menu just opened in the notes list stays open
    stopEdit(); keep.forEach(m => { if (!m.isConnected) document.body.appendChild(m); });
  }, 150);
});
document.addEventListener('pointerdown', e => {
  const eb = state.editing && state.blocks.get(state.editing); if (!eb || eb.type !== 'ink') return;
  if (e.target.closest('#b-' + eb.id + ',.menu,.pop,.modal,.bar,.selbar,.rpanel,.toast')) return;
  stopEdit();
}, true);
blocksEl.addEventListener('input', e => {
  const cell = e.target.closest('[data-cell]');
  if (cell) {
    const b = state.blocks.get(cell.closest('.blk').dataset.id); freezeMath(b); const [i, j] = cell.dataset.cell.split(',').map(Number);
    b.rows = rowsOf(b).map(r => r.slice()); while (b.rows[i].length <= j) b.rows[i].push(''); b.rows[i][j] = markMath(cell.value, b.rows[i][j]); delete b.text;
    refreshPreview(b); Store.saveBlock(state.docId, b, 700); return;
  }
  const f = e.target.closest('[data-field]'); if (!f) return;
  const blk = f.closest('.blk'); const b = blk && state.blocks.get(blk.dataset.id); if (!b) return; freezeMath(b);
  const field = f.dataset.field;
  if (field === 'cap') { if (b.type === 'ink') b.ink = Object.assign({}, b.ink, { cap: f.value }); else b.img = Object.assign({}, b.img, { cap: f.value }); }
  else if (f.dataset.eq) { if (e.inputType === 'insertText' && e.data) RT.shortFormTA(f); b[field] = f.value === f._was.v ? f._was.text : eqStore(f.value); }
  else b[field] = f.value;
  b.updated = now();
  if (f.tagName === 'TEXTAREA') autoSize(f);
  state.lastAuto = null;
  if (field === 'text' && maybeShortcut(b, f)) return;
  if (field === 'kind') { blk.querySelector('.slot').innerHTML = ''; renderBlock(b); focusField(b.id, {}); }
  else refreshPreview(b);
  Store.saveBlock(state.docId, b, 700);
  if (field === 'text' || field === 'title' || field === 'cap') { autoComplete(f); if (field === 'text') slashMenu(b, f); }
  clearTimeout(state.numT); state.numT = setTimeout(() => { computeNums(); renderSide(); updateDocStat(); layoutCmts(); }, 600);
});
function maybeShortcut(b, f) {
  if (b.type !== 'p' || f.selectionStart !== f.value.length) return false;
  const v = f.value; let m;
  if ((m = v.match(/^(#{1,3})\s$/))) { b.text = ''; convertBlocks([b.id], 'h' + m[1].length); return true; }
  if (/^eq:\s$/i.test(v)) { b.text = ''; convertBlocks([b.id], 'math'); return true; }
  if ((m = v.match(/^```([\w+#.-]*)\s$/))) { b.text = ''; b.lang = codeLang(m[1]); convertBlocks([b.id], 'code'); return true; }
  if (/^---$/.test(v)) { b.text = ''; convertBlocks([b.id], 'divider'); insertAfter(b.id, 'p'); return true; }
  if (/^\|\s$/.test(v)) { b.text = ''; convertBlocks([b.id], 'table'); return true; } // "| " (the space isn't left in the first cell; "|x| …" stays text)
  if (/^(draw|ink|sketch):\s$/i.test(v)) { b.text = ''; convertBlocks([b.id], 'ink'); return true; }
  if ((m = v.match(/^([A-Za-z]+)([:.])\s$/)) && PREFIX[m[1].toLowerCase()] && (m[2] === ':' || PREFIX_DOT.has(m[1].toLowerCase()))) { b.text = ''; convertBlocks([b.id], 'box:' + PREFIX[m[1].toLowerCase()]); state.lastAuto = { id: b.id, text: v }; return true; }
  if ((m = v.match(/^\[(todo|check|ask|try|star|!|error)\]\s$/i))) { b.text = ''; f.value = ''; const k = { todo: 'todo', check: 'check', ask: 'ask', try: 'pencil', star: 'star', '!': 'star', error: 'error' }[m[1].toLowerCase()]; b.marks = Object.assign({}, b.marks, { [k]: { t: now() } }); Store.saveBlock(state.docId, b, 0); renderBlock(b); return true; }
  return false;
}
// Backspace or ⌘Z right after "pf: " / "thm: " made a box: back to the words you typed, in a Text block (Notion)
function revertAuto(id) {
  const a = state.lastAuto; if (!a || a.id !== id || state.editing !== id) return false;
  const b = state.blocks.get(id); if (!b || b.type !== 'box' || (b.text || '').trim() || (b.title || '').trim()) { state.lastAuto = null; return false; }
  state.lastAuto = null; const top = state.undo[state.undo.length - 1];
  const prev = top && top.label === 'turn into' && top.before && top.before[id] && Object.keys(top.before).length === 1 ? top.before[id] : null;
  if (prev) state.undo.pop();
  const nb = Object.assign(prev ? clone(prev) : Object.assign({}, b, { type: 'p' }), { text: a.text }); if (!prev) { delete nb.kind; delete nb.title; }
  nb.updated = now(); state.blocks.set(id, nb); Store.saveBlock(state.docId, nb, 0);
  const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
  state.editing = null; state.field = null; renderAll(); startEdit(id, { caret: a.text.length });
  if (prev) state.editBefore = { [id]: snapBlock(prev) };
  return true;
}
blocksEl.addEventListener('keydown', e => {
  const cell = e.target.closest('[data-cell]');
  if (cell && e.key === 'Enter') {
    e.preventDefault(); const b = state.blocks.get(cell.closest('.blk').dataset.id); const [i, j] = cell.dataset.cell.split(',').map(Number);
    const rows = rowsOf(b); if (i === rows.length - 1) { tableAction(b, { dataset: { tb: 'addrow' } }); }
    setTimeout(() => focusField(b.id, { field: (i + 1) + ',' + j }), 0); return;
  }
  if (cell && e.key === 'Tab' && !e.shiftKey && !e.altKey && !MOD(e)) { // Tab in the last cell: a new row, in its first cell (Docs / Notion)
    const b = state.blocks.get(cell.closest('.blk').dataset.id); const [i, j] = cell.dataset.cell.split(',').map(Number); const rows = rowsOf(b);
    if (i === rows.length - 1 && j >= Math.max(...rows.map(r => r.length)) - 1) { e.preventDefault(); tableAction(b, { dataset: { tb: 'addrow' } }); setTimeout(() => focusField(b.id, { field: (i + 1) + ',0' }), 0); return; }
  }
  if (e.target.closest('.matom,.drawbox')) return;
  const f = e.target.closest('[data-field],[data-cell]'); if (!f) return;
  if (f.dataset.eq && !e.metaKey && !e.ctrlKey && !e.altKey) { // equation: Backspace right after a quick form undoes it; Tab steps out of ( ) / "…"
    const u = f._undo, o = f.selectionStart; if (e.key === 'Backspace' && u && f.value === u.now && o === f.selectionEnd) { e.preventDefault(); f._undo = null; f.value = u.old; f.setSelectionRange(u.o, u.o); f.dispatchEvent(new InputEvent('input', { bubbles: true })); return; }
    if (e.key === 'Tab' && !e.shiftKey && o === f.selectionEnd) { const to = RT.stepOut(f.value, o); if (to >= 0) { e.preventDefault(); f.setSelectionRange(to, to); return; } }
  }
  if (popKey(e)) return;
  const blk = f.closest('.blk'); const id = blk.dataset.id; const b = state.blocks.get(id);
  const mod = MOD(e);
  if (mod && e.key === 'Enter') { e.preventDefault(); insertAfter(id, 'p'); return; }
  if (e.key === 'Escape') { e.preventDefault(); if (document.querySelector('.pop.ac,.pop.pal,.pop.ins,.menu')) { closePops(); return; } stopEdit(true); return; } // a menu open: Esc closes it first
  if (mod && !e.shiftKey && !e.altKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); format({ b: 'bold', i: 'italic', u: 'underline' }[e.key.toLowerCase()]); return; }
  if (mod && e.shiftKey && (e.code === 'Digit8' || e.code === 'Digit7' || e.code === 'Digit9')) { e.preventDefault(); format(e.code === 'Digit8' ? 'ul' : e.code === 'Digit7' ? 'ol' : 'task'); return; } // like Google Docs
  if (mod && e.shiftKey && e.key.toLowerCase() === 'h') { e.preventDefault(); format('hl'); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'm') { e.preventDefault(); format('comment'); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openMarkMenu(null, [id]); return; }
  if (mod && e.key === ';') { e.preventDefault(); openPalette(); return; }
  if (mod && e.key.toLowerCase() === 'a' && isTA(f) && f.selectionStart === 0 && f.selectionEnd === f.value.length) { e.preventDefault(); stopEdit(); setSel(state.order.slice(), state.order[0]); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBlocks([id], e.key === 'ArrowUp' ? -1 : 1); return; }
  if (isTA(f) && b.type === 'code' && mod && !e.altKey && (e.key === '/' || e.code === 'Slash')) { e.preventDefault(); codeCommentTA(f); return; }
  if (isTA(f) && b.type === 'code' && e.key === 'Tab') { e.preventDefault(); codeIndent(f, e.shiftKey); return; }
  if (isTA(f) && b.type === 'code' && !mod && !e.altKey && !e.isComposing && codeKey(f, e)) { e.preventDefault(); return; }
  if (isTA(f) && e.key === 'Tab') { // Tab / Shift+Tab on a list line: one level in / out
    const s = f.value.lastIndexOf('\n', f.selectionStart - 1) + 1; const rest = f.value.slice(s);
    if (/^[ \u00a0\t]*([-•◦▪☐☑+]|\d+[.)])\s/.test(rest)) { e.preventDefault(); const c0 = f.selectionStart;
      if (!e.shiftKey) { f.setSelectionRange(s, s); typeText(f, '  '); f.setSelectionRange(c0 + 2, c0 + 2); }
      else { const ind = rest.match(/^[ \u00a0]*/)[0].length; const k = Math.min(2, ind); if (k) { f.setRangeText('', s, s + k); f.setSelectionRange(Math.max(s, c0 - k), Math.max(s, c0 - k)); f.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' })); } }
      return; }
  }
  // ```python + Enter: a code block in that language (the space version is in maybeShortcut)
  if (e.key === 'Enter' && !e.shiftKey && !mod && b && b.type === 'p' && f.dataset.field === 'text') { const m = String(f.value || '').replace(/[\u200b\uFEFF]/g, '').match(/^\s*```([\w+#.-]*)\s*$/); if (m) { e.preventDefault(); b.text = ''; b.lang = codeLang(m[1]); convertBlocks([b.id], 'code'); return; } }
  if (isTA(f) && e.key === 'Enter' && !e.shiftKey && !mod) {
    const s = f.value.lastIndexOf('\n', f.selectionStart - 1) + 1; const line = f.value.slice(s, f.selectionStart);
    const lm = line.match(/^([ \u00a0\t]*)([-•◦▪☐☑+]|(\d+)([.)]))\s(.*)$/);
    if (lm) { e.preventDefault(); if (!lm[5].trim()) { f.setSelectionRange(s, f.selectionStart); typeText(f, ''); } else typeText(f, '\n' + lm[1] + (lm[3] ? (+lm[3] + 1) + lm[4] : lm[2] === '☑' ? '☐' : lm[2]) + ' '); return; }
  }
  const atStart = f.selectionStart === 0 && f.selectionEnd === 0, atEnd = f.selectionStart === (f.value || '').length;
  if (e.key === 'Backspace' && !mod && !e.altKey && state.lastAuto && !(f.value || '').length && revertAuto(id)) { e.preventDefault(); return; }
  if (e.key === 'Backspace' && !(f.value || '').length && f.dataset.field === 'text' && !(b.type === 'box' && b.title) && b.type !== 'table') {
    e.preventDefault(); const prev = Extras.step(id, -1); state.editing = null; deleteBlocks([id], 'delete empty block'); if (prev) startEdit(prev); return;
  }
  // Notion-style: the blocks behave like one page of text
  if (RT.is(f) && f.dataset.field === 'text' && !mod && !e.altKey && !cell) {
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir); if (edge) { const nid = Extras.step(id, dir); if (nid) { e.preventDefault(); gotoBlock(nid, dir, edge.x); } return; } }
    if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.shiftKey) { const dir = e.key === 'ArrowUp' ? -1 : 1; const edge = caretEdge(f, dir, true); if (edge && state.order[state.order.indexOf(id) + dir]) { e.preventDefault(); selectAcross(f, dir); } return; }
    if (e.key === 'ArrowLeft' && atStart && !e.shiftKey) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } return; }
    if (e.key === 'ArrowRight' && atEnd && !e.shiftKey) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } return; }
    if (e.key === 'Backspace' && atStart && (f.value || '').length && !e.shiftKey) { if (mergeBlocks(id, -1)) e.preventDefault(); return; }
    if (e.key === 'Delete' && atEnd && !e.shiftKey) { if (mergeBlocks(id, 1)) e.preventDefault(); return; }
  }
  if (e.key === 'ArrowUp' && atStart && !e.shiftKey && !cell) { const nid = Extras.step(id, -1); if (nid) { e.preventDefault(); startEdit(nid); } }
  if (e.key === 'ArrowDown' && atEnd && !e.shiftKey && isTA(f)) { const nid = Extras.step(id, 1); if (nid) { e.preventDefault(); startEdit(nid, { at: 'start' }); } }
  if (f.dataset.field === 'title' && e.key === 'Enter') { e.preventDefault(); focusField(id, { field: 'text' }); return; }
  // Enter in a heading ends it (Notion): the words after the caret go on in a new Text block; Shift+Enter still breaks the line
  if (/^h[123]$/.test(b.type) && f.dataset.field === 'text' && isTA(f) && e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey && !e.isComposing) {
    e.preventDefault(); const v = f.value || '', c0 = f.selectionStart, c1 = f.selectionEnd;
    if (c0 === 0 && c1 === 0 && v.trim()) { // at the very start: an empty Text line above, the heading stays where the caret is
      const i = state.order.indexOf(id); const pp = i > 0 ? state.blocks.get(state.order[i - 1]).pos : b.pos - 1024;
      const nb = newBlock('p'); nb.pos = (pp + b.pos) / 2; change('add block', [], () => { state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0); return [nb.id]; });
      sortOrder(); renderAll(); focusField(id, { caret: 0 }); return; }
    b.text = v.slice(0, c0).replace(/\s+$/, ''); const tail = v.slice(c1).replace(/^\s+/, ''); b.updated = now(); Store.saveBlock(state.docId, b, 0);
    stopEdit(); const nb = insertAfter(id, 'p', tail ? { text: tail } : {}, false); if (nb) startEdit(nb.id, { caret: 0 }); return;
  }
  if (RT.is(f) && e.key === 'Enter' && !mod && !e.defaultPrevented) { e.preventDefault(); typeText(f, '\n'); }
});
function isTA(f) { return !!f && (f.tagName === 'TEXTAREA' || RT.is(f)); }
// ---------------------------------------------------------------- moving and merging across blocks (Notion-style)
// where the caret is on screen; null unless it sits on the first (dir < 0) / last (dir > 0) line of the text
function caretRect() {
  const s = getSelection(); if (!s.rangeCount) return null; const r = s.getRangeAt(0).cloneRange(); r.collapse(!(s.focusNode === r.endContainer && s.focusOffset === r.endOffset));
  let q = [...r.getClientRects()].find(x => x.height); if (q) return q;
  const n = r.startContainer, o = r.startOffset;
  if (n.nodeType === 3 && n.data.length) { const r2 = document.createRange(); if (o > 0) { r2.setStart(n, o - 1); r2.setEnd(n, o); const x = r2.getBoundingClientRect(); if (x.height) return { left: x.right, right: x.right, top: x.top, bottom: x.bottom, height: x.height }; } if (o < n.data.length) { r2.setStart(n, o); r2.setEnd(n, o + 1); const x = r2.getBoundingClientRect(); if (x.height) return { left: x.left, right: x.left, top: x.top, bottom: x.bottom, height: x.height }; } }
  const el = n.nodeType === 1 ? (n.childNodes[o] && n.childNodes[o].nodeType === 1 ? n.childNodes[o] : n.childNodes[o - 1] && n.childNodes[o - 1].nodeType === 1 ? n.childNodes[o - 1] : n) : n.parentElement;
  const x = el && el.getBoundingClientRect && el.getBoundingClientRect(); return x && x.height ? x : null;
}
function caretEdge(f, dir, anySel) {
  const s = getSelection(); if (!s.rangeCount || (!anySel && !s.isCollapsed)) return null;
  const q = caretRect(); if (!q) return null;
  const all = document.createRange(); all.selectNodeContents(f); const rs = [...all.getClientRects()].filter(x => x.height && x.width >= 0);
  if (!rs.length) return { x: q.left };
  const lh = parseFloat(getComputedStyle(f).lineHeight) || 24;
  if (dir < 0) { const top = Math.min(...rs.map(x => x.top)); return q.top - top < lh * 0.7 ? { x: q.left } : null; }
  const bot = Math.max(...rs.map(x => x.bottom)); return bot - q.bottom < lh * 0.7 ? { x: q.left } : null;
}
// into the block above / below, the caret at the same horizontal spot on its nearest line
function gotoBlock(nid, dir, x) {
  const el = $('b-' + nid); const b = state.blocks.get(nid); if (!el || !b) return;
  const v = el.querySelector('.view'); let y = null;
  if (v && ['p', 'h1', 'h2', 'h3', 'box'].includes(b.type)) { const r = document.createRange(); r.selectNodeContents(v.querySelector('.bb') || v); const rs = [...r.getClientRects()].filter(q => q.height);
    if (rs.length) { const q = dir < 0 ? rs.reduce((a, c) => c.bottom > a.bottom ? c : a) : rs.reduce((a, c) => c.top < a.top ? c : a); y = q.top + Math.min(q.height / 2, 10); } }
  if (y == null) { startEdit(nid, dir < 0 ? {} : { at: 'start' }); return; }
  startEdit(nid, { cx: x, cy: y, noAtom: true });
}
// Backspace at the start of a block joins it to the one above; Delete at the end pulls the next one up (as in Notion)
function mergeBlocks(id, dir) {
  const i = state.order.indexOf(id); const oid = state.order[i + dir]; if (!oid) return false;
  if (Extras.shut(state.blocks.get(oid))) { stopEdit(); Extras.reveal(oid); setSel([oid], oid); return true; } // never join with a block that is shut: it opens, selected
  const TXT = ['p', 'h1', 'h2', 'h3'];
  const [aid, bid] = dir < 0 ? [oid, id] : [id, oid]; const A = state.blocks.get(aid), B = state.blocks.get(bid); if (!A || !B) return false;
  if (!(TXT.includes(A.type) || A.type === 'box') || !TXT.includes(B.type)) { if (dir < 0) { stopEdit(); setSel([oid], oid); } return true; } // a drawing, image, equation…: select it (Backspace again deletes it)
  const f = $('b-' + id) && $('b-' + id).querySelector('.rt[data-field="text"]'); if (f) state.blocks.get(id).text = f.value;
  stopEdit();
  const at = (A.text || '').length;
  change('merge blocks', [aid, bid], () => { A.text = (A.text || '') + (B.text || ''); A.updated = now(); for (const k of ['comments', 'folds']) if ((B[k] || []).length) A[k] = (A[k] || []).concat(B[k]); if (B.qa) A.qa = Object.assign({}, B.qa, A.qa || {}); if (B.marks) A.marks = Object.assign({}, B.marks, A.marks || {}); /* (its comments, answers and marks come along) */ Store.saveBlock(state.docId, A, 0); state.blocks.delete(bid); Store.deleteBlock(state.docId, bid); });
  sortOrder(); renderAll(); startEdit(aid, { caret: at });
  return true;
}
// Shift+↑/↓ past the first/last line: the selection carries on into the neighbouring blocks (then copy it)
function selectAcross(f, dir) {
  const s = getSelection(); if (!s.rangeCount) return;
  const ar = document.createRange(); ar.setStart(s.anchorNode, s.anchorOffset); let aq = [...ar.getClientRects()].find(x => x.height); if (!aq) { const t = s.anchorNode; aq = (t.nodeType === 1 ? t : t.parentElement).getBoundingClientRect(); }
  const fq = caretRect(); const ax = aq.left, ay = aq.top + aq.height / 2;
  stopEdit();
  const caretAt = (x, y) => document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : (p => { if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; })(document.caretPositionFromPoint && document.caretPositionFromPoint(x, y));
  const a = caretAt(ax, ay); if (!a) return;
  const sel = getSelection(); sel.setBaseAndExtent(a.startContainer, a.startOffset, a.startContainer, a.startOffset);
  lineStep(sel, fq ? fq.left : ax, fq ? (dir > 0 ? fq.bottom : fq.top) : ay, dir);
}
// move the selection's moving end one line up/down by position (skips the gaps and buttons between blocks)
function lineStep(sel, x, y, dir) {
  const caretAt = (x, y) => document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : (p => { if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; })(document.caretPositionFromPoint && document.caretPositionFromPoint(x, y));
  const okNode = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('#blocks .view') && !e.closest('button,.tools,.gut,.mks,.katex-mathml'); };
  for (let k = 1; k < 60; k++) { const yy = y + dir * (k * 6); const r = caretAt(x, yy); if (r && okNode(r.startContainer)) { const q = [...r.getClientRects()].find(z => z.height); if (q && (dir > 0 ? q.top < y - 1 : q.bottom > y + 1)) continue; try { sel.extend(r.startContainer, r.startOffset); } catch (e) {} return true; } }
  return false;
}
// …and keeps extending with Shift+arrows while the notes are selected as text
document.addEventListener('keydown', e => {
  if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !/^Arrow(Up|Down|Left|Right)$/.test(e.key)) return;
  const t = e.target; if (t && t.closest && t.closest('input,textarea,[contenteditable="true"]')) return;
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return; const n = s.focusNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); if (!el || !el.closest('#blocks')) return;
  e.preventDefault();
  if (/Up|Down/.test(e.key)) { const r = document.createRange(); r.setStart(s.focusNode, s.focusOffset); let q = [...r.getClientRects()].find(z => z.height); if (!q) { const el2 = s.focusNode.nodeType === 1 ? s.focusNode : s.focusNode.parentElement; q = el2.getBoundingClientRect(); } const dir = e.key === 'ArrowUp' ? -1 : 1; lineStep(s, q.left, dir > 0 ? q.bottom : q.top, dir); return; }
  try { s.modify('extend', e.key === 'ArrowLeft' ? 'backward' : 'forward', 'character'); } catch (x) {}
}, true);
// insert text the way typing does, so the browser's own ⌘Z keeps working inside the box
// code block: Tab indents (several lines selected → all of them), Shift+Tab takes 4 spaces (or a tab) off each line — like any code editor.
// The change goes in with the browser's own insertText, so ⌘Z undoes it as one step.
// code colours while you type (Nov 11, user): the same highlight.js colouring as when reading, drawn under a see-through textarea
function codeHl(t) { const pre = t.previousElementSibling; if (!pre || !pre.classList.contains('codehl')) return; const sel = t.closest('.codeb') && t.closest('.codeb').querySelector('select[data-field="lang"]');
  const bk = t.closest('.blk'), cb = bk && state.blocks.get(bk.dataset.id);
  pre.firstChild.innerHTML = markCode(codeHtml(t.value, sel ? sel.value : 'python'), t.value, cb && cb.hls) + '\n'; }
document.addEventListener('input', e => { if (e.target.matches && e.target.matches('textarea.ip-code')) codeHl(e.target); }, true);
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('select[data-field="lang"]')) { const c = e.target.closest('.codeb'); const t = c && c.querySelector('textarea.ip-code'); if (t) codeHl(t); } }, true);
function codeIndent(f, out) {
  const v = f.value, s0 = f.selectionStart, e0 = f.selectionEnd;
  if (!out && s0 === e0) { typeText(f, '    '); return; }
  if (!out && v.slice(s0, e0).indexOf('\n') < 0 && !(s0 === v.lastIndexOf('\n', s0 - 1) + 1 && (e0 === v.length || v[e0] === '\n') && e0 > s0)) { typeText(f, '    '); return; } // words within one line: replaced by the indent, as usual
  const ls = v.lastIndexOf('\n', s0 - 1) + 1; let le = e0 > s0 && v[e0 - 1] === '\n' ? e0 - 1 : e0; le = v.indexOf('\n', le); if (le < 0) le = v.length;
  const lines = v.slice(ls, le).split('\n'); let first = 0, total = 0;
  const next = lines.map((l, i) => { if (!out) { if (!l && lines.length > 1) return l; if (i === 0) first = 4; total += 4; return '    ' + l; } const m = l.match(/^( {1,4}|\t)/); const n = m ? m[0].length : 0; if (i === 0) first = -n; total -= n; return l.slice(n); }).join('\n');
  if (next === v.slice(ls, le)) return;
  f.setSelectionRange(ls, le); if (!document.execCommand('insertText', false, next)) { f.setRangeText(next, ls, le, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
  if (s0 === e0) { const c = Math.max(ls, s0 + first); f.setSelectionRange(c, c); } else f.setSelectionRange(s0 === ls ? ls : Math.max(ls, s0 + first), Math.max(ls, e0 + total));
}
// code block typing like a code editor (Nov 18, user): Enter keeps the line's indent (one level more after ( [ { or a colon,
// one less after return / pass / break…); brackets and quotes close themselves; typing the closer steps over it;
// a closer typed on an empty indented line moves back one level; Backspace between a pair removes both, and in leading spaces goes back to the last tab stop.
// Every change goes in through typeText, so ⌘Z undoes it as one step.
// ⌘/ / Ctrl+/ in code (Nov 18, user): comments out the caret's line, or every line the selection touches; again uncomments them.
// Also on code blocks selected as blocks, and on words highlighted in a code block you're reading (just those lines).
const CODE_CMT = { python: '#', r: '#', julia: '#', bash: '#', ruby: '#', yaml: '#', text: '#', c: '//', cpp: '//', csharp: '//', java: '//', kotlin: '//', swift: '//', go: '//', rust: '//', javascript: '//', typescript: '//', php: '//', json: '//', sql: '--', lua: '--', matlab: '%', latex: '%', html: ['<!--', '-->'], markdown: ['<!--', '-->'], css: ['/*', '*/'] };
// lines a..b of the text (by character offsets) commented / uncommented → { text, ls, len } (ls, len: where the changed lines now sit)
function codeToggleComment(v, a, b, lang) {
  const c = CODE_CMT[lang] || '#', wrap = Array.isArray(c), o = wrap ? c[0] : c, cl = wrap ? c[1] : '';
  const ls = v.lastIndexOf('\n', a - 1) + 1; let le = b > a && v[b - 1] === '\n' ? b - 1 : b; le = v.indexOf('\n', le); if (le < 0) le = v.length;
  const lines = v.slice(ls, le).split('\n'); const used = lines.filter(l => l.trim()); const lead = l => l.length - l.trimStart().length;
  const isC = l => l.trimStart().startsWith(o) && (!wrap || l.trimEnd().endsWith(cl));
  let out;
  if (used.length && used.every(isC)) out = lines.map(l => { if (!l.trim()) return l; const i = lead(l); let r = l.slice(i + o.length); if (r[0] === ' ') r = r.slice(1);
    if (wrap) { r = r.trimEnd(); r = r.slice(0, r.length - cl.length).replace(/ $/, ''); } return l.slice(0, i) + r; });
  else { const tg = used.length ? used : lines; const min = Math.min(...tg.map(lead)); // the marks line up at the least-indented line, like code editors
    out = lines.map(l => used.length && !l.trim() ? l : l.slice(0, min) + o + ' ' + l.slice(min) + (wrap ? ' ' + cl : '')); }
  const nx = out.join('\n'); return { text: v.slice(0, ls) + nx + v.slice(le), ls, len: nx.length, old: le - ls };
}
function codeCommentTA(f) {
  const v = f.value, s0 = f.selectionStart, e0 = f.selectionEnd; const sel = f.closest('.codeb') && f.closest('.codeb').querySelector('select[data-field="lang"]');
  const r = codeToggleComment(v, s0, e0, sel ? sel.value : 'python'); if (r.text === v) return;
  const le = r.ls + r.old; f.setSelectionRange(r.ls, le); const nx = r.text.slice(r.ls, r.ls + r.len);
  if (!document.execCommand('insertText', false, nx)) { f.setRangeText(nx, r.ls, le, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
  if (s0 === e0) { const fl = nx.split('\n')[0].length - v.slice(r.ls, le).split('\n')[0].length; const c = Math.max(r.ls, Math.min(r.ls + r.len, s0 + fl)); f.setSelectionRange(c, c); }
  else f.setSelectionRange(r.ls, r.ls + r.len); // the whole lines stay selected, so ⌘/ again undoes it
}
// not typing: the selected code blocks (all their lines), or the lines of code blocks under highlighted words
function commentCodeOutside() {
  const todo = []; // [id, a, b]
  if (state.sel.size) { for (const id of selIds()) { const b = state.blocks.get(id); if (b && b.type === 'code') todo.push([id, 0, (b.text || '').length]); } }
  else { const s = getSelection(); if (!s || s.isCollapsed || !s.rangeCount) return false; const rg = s.getRangeAt(0);
    document.querySelectorAll('#blocks .blk').forEach(el => { const b = state.blocks.get(el.dataset.id); const code = el.querySelector('.view pre code'); if (!b || b.type !== 'code' || !code || !rg.intersectsNode(code)) return;
      const at = (n, o) => { if (!code.contains(n)) return null; const r = document.createRange(); r.setStart(code, 0); r.setEnd(n, o); return r.toString().length; };
      const a = at(rg.startContainer, rg.startOffset), z = at(rg.endContainer, rg.endOffset); todo.push([b.id, a == null ? 0 : a, z == null ? (b.text || '').length : z]); }); }
  if (!todo.length) return false;
  const ids = todo.map(t => t[0]);
  change('comment code', ids, () => { for (const [id, a, z] of todo) { const b = state.blocks.get(id); const r = codeToggleComment(b.text || '', a, z, b.lang || 'python'); b.text = r.text; b.updated = now(); Store.saveBlock(state.docId, b, 0); } });
  const keep = selIds(), anc = state.selAnchor; renderAll(); if (keep.length) setSel(keep, anc);
  return true;
}
const CODE_PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'", '`': '`' };
function codeKey(f, e) {
  const v = f.value, s = f.selectionStart, en = f.selectionEnd, k = e.key;
  const ls = v.lastIndexOf('\n', s - 1) + 1, before = v.slice(ls, s), next = v[en] || '', prev = v[s - 1] || '';
  const ind = before.match(/^[ \t]*/)[0], unit = ind.indexOf('\t') >= 0 && ind.indexOf(' ') < 0 ? '\t' : '    ';
  const sel = f.closest('.codeb') && f.closest('.codeb').querySelector('select[data-field="lang"]'); const lang = sel ? sel.value : 'python';
  const put = (text, c0, c1) => { typeText(f, text); if (c0 != null) f.setSelectionRange(c0, c1 == null ? c0 : c1); };
  const del = (a, b) => { f.setSelectionRange(a, b); let ok = false; try { ok = document.execCommand('delete'); } catch (x) {} if (!ok) { f.setRangeText('', a, b, 'start'); f.dispatchEvent(new Event('input', { bubbles: true })); } f.setSelectionRange(a, a); };
  const closer = c => c === ')' || c === ']' || c === '}';
  if (k === 'Enter' && !e.shiftKey) {
    const t = before.replace(/\s+$/, ''), last = t.slice(-1);
    const open = last === '(' || last === '[' || last === '{', colon = last === ':' && !/^\s*(#|\/\/)/.test(t);
    let ni = ind;
    if (open || colon) ni = ind + unit;
    else if (lang === 'python' && /^\s*(return|pass|break|continue|raise)\b/.test(before) && s === en && !v.slice(s, v.indexOf('\n', s) < 0 ? v.length : v.indexOf('\n', s)).trim()) ni = ind.endsWith(unit) ? ind.slice(0, -unit.length) : ind;
    if (open && s === en && next === CODE_PAIRS[last] && before.endsWith(last)) { put('\n' + ni + '\n' + ind, s + 1 + ni.length); return true; } // {|} → the caret on its own indented line, } below
    if (s === en) f.setSelectionRange(s, s + (v.slice(s).match(/^[ \t]*/)[0].length)); // spaces after the caret go
    put('\n' + ni); return true;
  }
  if (k === 'Backspace' && s === en && s > 0) {
    if (CODE_PAIRS[prev] && CODE_PAIRS[prev] === next && (closer(next) || prev === next)) { del(s - 1, s + 1); return true; }
    if (before.length && /^ +$/.test(before)) { const n = before.length % 4 || 4; del(s - Math.min(n, before.length), s); return true; }
    return false;
  }
  if (k.length !== 1) return false;
  if (closer(k)) {
    if (s === en && next === k) { f.setSelectionRange(s + 1, s + 1); return true; } // step over the one already there
    if (s === en && before.length && !before.trim() && ind.endsWith(unit)) { f.setSelectionRange(s - unit.length, s); put(k); return true; } // }, ] or ) on an empty line: one level back
    return false;
  }
  if (!CODE_PAIRS[k]) return false;
  const q = k === '"' || k === "'" || k === '`';
  if (s !== en) { const inner = v.slice(s, en); put(k + inner + CODE_PAIRS[k], s + 1, s + 1 + inner.length); return true; } // selected words: wrapped, still selected
  if (q && next === k) { f.setSelectionRange(s + 1, s + 1); return true; }
  if (q && k !== '`' && lang === 'python' && before.endsWith(k + k) && !before.endsWith(k + k + k) && (!next || /\s/.test(next))) { put(k + k + k + k, s + 1); return true; } // """ docstring: closed with """
  if (next && !/[\s)\]},;:]/.test(next)) return false; // in front of a word: just the one character
  if (q) {
    if (prev === '\\') return false;
    if (/[\w]/.test(prev) && !(/^[fFrRbBuU]{1,2}$/.test((before.match(/\w+$/) || [''])[0]) && lang === 'python')) return false; // don't, it's: an apostrophe (Python f' r' b' still pair)
    if (k === '`' && !/^(javascript|typescript|bash|go|markdown)$/.test(lang)) return false;
  }
  put(k + CODE_PAIRS[k], s + 1); return true;
}
function typeText(f, text) {
  if (RT.is(f)) { f.focus(); RT.insert(f, text); return; }
  f.focus();
  let ok = false; try { ok = document.execCommand('insertText', false, text); } catch (e) {}
  if (!ok) { const s = f.selectionStart, en = f.selectionEnd; f.setRangeText(text, s, en, 'end'); f.dispatchEvent(new Event('input', { bubbles: true })); }
}

// ---------------------------------------------------------------- global keys
document.addEventListener('keydown', e => {
  const mod = MOD(e); const k = e.key.toLowerCase();
  const inField = e.target.closest && e.target.closest('textarea,input,select,[contenteditable],.drawbox');
  if (e.target.closest && e.target.closest('embedpdf-container')) return; // the PDF reader handles its own keys
  if (mod && k === 'f') { e.preventDefault(); if (Panel.reader && Panel.tab === 'read' && (Panel._overReader || (e.target.closest && e.target.closest('#rpanel')))) Panel.openFind(); else openFind(); return; }
  if (mod && k === 'g' && !e.altKey && !(e.target.closest && e.target.closest('#rpanel'))) { e.preventDefault(); if ($('findbar').hidden || !state.find.q) openFind(); else stepFind(e.shiftKey ? -1 : 1); return; } // next / previous match
  if (mod && (k === '/' || e.code === 'Slash') && !e.altKey) { if (e.defaultPrevented) return; e.preventDefault(); if (!inField && !document.querySelector('.modal') && commentCodeOutside()) return; toggleHelp(); return; }
  if (e.key === 'Escape') { closePops(); hidePreview(); $('help').hidden = true; if (!document.querySelector('.modal') && !inField) clearSel(); }
  if (document.querySelector('.modal')) return;
  if (inField) return;
  if (e.key === '?' && !mod && !e.altKey) { e.preventDefault(); toggleHelp(); return; }
  if (mod && k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) { e.preventDefault(); redo(); return; }
  if (mod && k === ';') { e.preventDefault(); openPalette(); return; }
  if (mod && k === 'a') { e.preventDefault(); setSel(state.order.slice(), state.order[0]); return; }
  // Ctrl/⌘+V with nothing being edited: browsers send no paste event there, so a hidden paste target takes it (blocks copied in another tab /
  // the other notebook arrive through it); if still nothing arrives (Safari), paste this page's own last copy
  if (mod && k === 'v' && !e.shiftKey) { const pc = pasteCatcher(); pc.textContent = ''; pc.focus({ preventScroll: true });
    clearTimeout(window.__pastePend); window.__pastePend = setTimeout(() => { window.__pastePend = 0; pc.blur(); if (state.clip) pasteBlocks(selIds().pop()); }, 250); return; }
  if ((e.key === 'Delete' || e.key === 'Backspace') && !mod && !e.altKey) { const sel = getSelection(); if (sel && !sel.isCollapsed && sel.rangeCount && $('blocks').contains(sel.getRangeAt(0).commonAncestorContainer) && deleteSelText(sel)) { e.preventDefault(); return; } }
  if (mod && !e.shiftKey && !e.altKey && (k === '.' || k === ',')) { const sel = getSelection(); if (sel && !sel.isCollapsed) { e.preventDefault(); format(k === '.' ? 'sup' : 'sub'); return; } }
  if (!state.sel.size) {
    if (e.key === 'Enter' && state.order.length && document.activeElement === document.body) { e.preventDefault(); startEdit(state.order[state.order.length - 1]); }
    return;
  }
  const ids = selIds();
  // a toolbar / sidebar button or tab has the focus (you just clicked it): its keys are its own, not the selected blocks'
  if (!mod && /^(Enter| |Backspace|Delete|Arrow(Up|Down|Left|Right))$/.test(e.key) && e.target.closest && e.target.closest('button,a,[role="tab"],[role="menuitem"],summary') && !e.target.closest('#blocks')) return;
  if (mod && e.key === 'Enter') { e.preventDefault(); insertAfter(ids[ids.length - 1], 'p'); return; } // ⌘↵: a new block below, a Claude answer or the Ask Claude chat while blocks are still selected: ⌘C / Ctrl+C copies those words (the copy handler below), not the blocks
  if ((mod && (k === 'c' || k === 'x')) || ((e.key === 'Delete' || e.key === 'Backspace') && !mod)) { const s = getSelection(); const n = s && !s.isCollapsed && s.rangeCount && s.toString().trim() && s.anchorNode; const ne = n && (n.nodeType === 1 ? n : n.parentElement);
    if (ne && (ne.closest(CLIP_SRC) || !ne.closest('#blocks'))) { if (mod && k === 'x') e.preventDefault(); return; }
    if (ne && !mod) { const bl = ne.closest('#blocks .blk'); if (bl && state.blocks.get(bl.dataset.id)) { e.preventDefault(); s.removeAllRanges(); clearSel(); startEdit(bl.dataset.id); toast('Only part was highlighted, so the block is kept — delete that part here'); return; } } }
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteBlocks(ids); return; }
  if (mod && k === 'c') { e.preventDefault(); copyBlocks(ids); return; }
  if (mod && k === 'x') { e.preventDefault(); copyBlocks(ids, true); return; }
  if (mod && k === 'd') { e.preventDefault(); duplicateBlocks(ids); return; }
  if (mod && e.shiftKey && k === 'k') { e.preventDefault(); openMarkMenu(null, ids); return; }
  if (e.key === 'Enter') { e.preventDefault(); startEdit(ids[0]); return; }
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveBlocks(ids, e.key === 'ArrowUp' ? -1 : 1); return; }
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault(); const cur = e.key === 'ArrowUp' ? ids[0] : ids[ids.length - 1]; const nid = Extras.step(cur, e.key === 'ArrowUp' ? -1 : 1); if (!nid) return; const i = state.order.indexOf(nid), j = state.order.indexOf(cur);
    if (e.shiftKey) setSel(ids.concat(state.order.slice(Math.min(i, j), Math.max(i, j) + 1).filter(x => !ids.includes(x))), state.selAnchor); /* (with the shut ones it passes) */ else setSel([nid], nid);
    $('b-' + nid).scrollIntoView({ block: 'nearest' });
  }
});
// ---------------------------------------------------------------- math survives copy & paste
// copying rendered notes / comments / chat puts the LaTeX ($…$) on the clipboard instead of KaTeX's jumbled glyphs
document.addEventListener('copy', e => {
  const sel = getSelection(); if (!sel || sel.isCollapsed || !sel.rangeCount || !e.clipboardData) return;
  const t = e.target; if (t && t.closest && t.closest('textarea,input,.rt')) return;
  const r = sel.getRangeAt(0); const ca = r.commonAncestorContainer; const el = ca.nodeType === 1 ? ca : ca.parentElement;
  // text selected in the notes (one block or across several): keep formatting, math and the breaks between blocks
  // text selected in a comment, a Claude reply, an ✦ Explain result or the Ask Claude chat: its own text with line breaks and $math$, without the buttons
  if (el && el.closest(CLIP_SRC)) { const x = richSelText(r); if (x && x.plain.trim()) { e.preventDefault(); e.clipboardData.setData('text/plain', x.plain); e.clipboardData.setData('text/html', x.html); return; } }
  if (el && (el.closest('#blocks') || el.id === 'blocks')) { const x = viewSelCopy(r); if (x && x.plain.trim()) { const box = document.createElement('div'); box.appendChild(r.cloneContents()); e.preventDefault(); e.clipboardData.setData('text/plain', x.plain); e.clipboardData.setData('text/html', '<span data-nbrt="' + encodeURIComponent(x.markup) + '"></span>' + box.innerHTML); RT._clip = x; return; } }
  const box = document.createElement('div'); box.appendChild(r.cloneContents());
  if (!box.querySelector('.katex') && !(el && el.closest('.katex'))) return;
  e.preventDefault(); e.clipboardData.setData('text/plain', kmacPlain(selSource(r))); e.clipboardData.setData('text/html', box.innerHTML);
});
// copying in comments / Claude replies / ✦ Explain / Ask Claude (Nov 12, user: "there is an issue with copying things in comments or in the Ask Claude panel")
const CLIP_SRC = '.cmt, .ai, #msgs, .msg';
function richSelText(range) {
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && (e.closest('.katex-display') || e.closest('.katex')); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  const marks = []; for (const k of new Set([k0, k1].filter(Boolean))) { let pt = null; try { pt = partialTex(k, range); } catch (e) {} if (pt) { k.dataset.cpo = pt; marks.push(k); } }
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  let box;
  try { box = document.createElement('div'); box.appendChild(range.cloneContents()); } finally { marks.forEach(k => delete k.dataset.cpo); }
  const chrome = '.katex-mathml,button,.ract,.mrow,.cbtns,.ced,.cr,.cr2,.creply,.redited,.drawbox,svg,canvas,script,style,input,textarea,select,label';
  const hb = box.cloneNode(true); hb.querySelectorAll('button,.ract,.mrow,.cbtns,.ced,.cr,.cr2,.creply,input,textarea,select,label').forEach(k => k.remove());
  const cpo = k => k.dataset.cpo || (k.querySelector('[data-cpo]') || {}).dataset?.cpo;
  box.querySelectorAll('.katex-display').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '\n$ ' + a.textContent.trim() + ' $\n' : '')); });
  box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
  box.querySelectorAll(chrome).forEach(k => k.remove());
  box.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; li.prepend(ol ? ([...li.parentElement.children].indexOf(li) + 1) + '. ' : '- '); });
  box.querySelectorAll('br').forEach(b => b.replaceWith('\n'));
  box.querySelectorAll('div,p,li,h1,h2,h3,h4,h5,tr,pre,blockquote').forEach(d => d.prepend(d.tagName === 'P' && d.previousElementSibling ? '\n\n' : '\n')); // paragraphs keep their blank line
  box.querySelectorAll('td,th').forEach(d => { if (d.previousElementSibling) d.prepend('\t'); });
  const plain = kmacPlain(box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
  return { plain, html: hb.innerHTML };
}
// the notes' private shorthands (\E, \Var, \indep …) spelled out, for text that leaves the notebook (text/plain only; internal markup keeps them)
function kmacPlain(s) { return String(s || '').replace(/\\(?:dimn|coloneqq|E|R|N|Z|Q|PP|F|B|iid|indep|eqd|Var|Cov|Corr)(?![A-Za-z])/g, m => m === '\\dimn' ? '\\textcolor{gray}' : KMAC[m] || m);
}
// a selection over rendered blocks → note source ({markup}) and plain text ({plain}), one blank line between blocks
function viewSelCopy(range) {
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.katex-display') || (e && e.closest('.katex')); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  // a formula only partly selected: copy just the selected pieces of it (marked on the element while the selection is cloned)
  const marks = []; for (const k of new Set([k0, k1].filter(Boolean))) { const pt = partialTex(k, range); if (pt) { k.dataset.cpo = pt; marks.push(k); } }
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  try { return viewSelCopy0(range); } finally { marks.forEach(k => delete k.dataset.cpo); }
}
function viewSelCopy0(range) {
  const blks = [...document.querySelectorAll('#blocks > .blk')].filter(el => range.intersectsNode(el)); if (!blks.length) return null;
  const mk = [], pl = [];
  for (const el of blks) {
    const v = el.querySelector('.view'); if (!v || !range.intersectsNode(v)) continue;
    const r = document.createRange(); r.selectNodeContents(v);
    if (v.contains(range.startContainer)) r.setStart(range.startContainer, range.startOffset);
    if (v.contains(range.endContainer)) r.setEnd(range.endContainer, range.endOffset);
    if (r.collapsed) continue;
    let frag = r.cloneContents(); let n = r.commonAncestorContainer; if (n.nodeType === 3) n = n.parentNode;
    while (n && n !== v && v.contains(n)) { if (/^(B|STRONG|I|EM|U|MARK|CODE|SPAN)$/.test(n.tagName)) { const w = n.cloneNode(false); w.appendChild(frag); frag = document.createDocumentFragment(); frag.appendChild(w); } n = n.parentNode; }
    const box = document.createElement('div'); box.appendChild(frag);
    const bt = state.blocks.get(el.dataset.id) || {};
    if (bt.type === 'code') { box.querySelectorAll('.lang,button').forEach(k => k.remove()); const ct = box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\n+$/, ''); if (ct.trim()) { mk.push('```' + (bt.lang || '') + '\n' + ct + '\n```'); pl.push(ct); } continue; } // multi-line code stays a code block
    box.querySelectorAll('.bh').forEach(h => [...h.children].forEach((c, i) => { if (i && c.textContent.trim()) c.prepend(' — '); })); // "Theorem 5 — Covariance", not "Theorem 5Covariance"
    const cpo = (k) => k.dataset.cpo || (k.querySelector('[data-cpo]') || {}).dataset?.cpo || (k.parentElement && k.parentElement.closest('[data-cpo]') || {}).dataset?.cpo;
    box.querySelectorAll('.katex-display').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '\n$ ' + a.textContent.trim() + ' $\n' : '')); });
    box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); const o = cpo(k); k.replaceWith(document.createTextNode(o ? '$' + o + '$' : a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
    box.querySelectorAll('.katex-mathml,button,.drawbox,svg,canvas,script,style,.mks,.cmtinline,input,textarea').forEach(k => k.remove());
    box.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; const d = document.createElement('div'); d.append(li.classList.contains('task') ? (li.classList.contains('done') ? '☑ ' : '☐ ') : ol ? ([...li.parentElement.children].indexOf(li) + 1) + '. ' : '- '); while (li.firstChild) d.appendChild(li.firstChild); li.replaceWith(d); });
    box.querySelectorAll('ul,ol').forEach(u => { const d = document.createElement('div'); while (u.firstChild) d.appendChild(u.firstChild); u.replaceWith(d); });
    const pb = box.cloneNode(true); pb.querySelectorAll('td,th').forEach(d => { if (d.previousElementSibling) d.prepend('\t'); }); // table cells: tab-separated, one row per line
    box.querySelectorAll('table').forEach(tb => { const d = document.createElement('div'); tb.querySelectorAll('tr').forEach(tr => { const row = document.createElement('div'); row.append('| '); [...tr.children].forEach((c, i) => { if (i) row.append(' | '); while (c.firstChild) row.appendChild(c.firstChild); }); row.append(' |'); d.appendChild(row); }); tb.replaceWith(d); }); // markup: | a | b |
    let m = ''; try { m = RT.ser(box); } catch (e) { m = box.textContent; }
    pb.querySelectorAll('br').forEach(b => b.replaceWith('\n')); pb.querySelectorAll('div,p,h1,h2,h3,h4,tr').forEach(d => { d.prepend(d.tagName === 'P' && d.previousElementSibling ? '\n\n' : '\n'); }); // paragraphs keep their blank line
    m = m.replace(/[\u200b\uFEFF]/g, '').replace(/\n{3,}/g, '\n\n').trim(); const p = pb.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (m) mk.push(m); if (p) pl.push(p);
  }
  return { markup: mk.join('\n\n'), plain: kmacPlain(pl.join('\n\n')) };
}
// drag out of the block you are typing in and the selection carries on across the other blocks (as in Notion)
let xDrag = null;
const caretAt = (x, y) => { if (document.caretRangeFromPoint) return document.caretRangeFromPoint(x, y); const p = document.caretPositionFromPoint && document.caretPositionFromPoint(x, y); if (!p) return null; const r = document.createRange(); r.setStart(p.offsetNode, p.offset); return r; };
document.addEventListener('mousedown', e => { xDrag = null; if (e.button !== 0 || e.detail > 1) return; const rt = e.target.closest && e.target.closest('.blk.editing .rt'); if (!rt || (e.target.closest && e.target.closest('.matom'))) return; xDrag = { x: e.clientX, y: e.clientY, id: state.editing, on: false }; }, true);
document.addEventListener('mousemove', e => {
  if (!xDrag) return; if (!(e.buttons & 1)) { xDrag = null; return; }
  if (!xDrag.on) {
    const over = document.elementFromPoint(e.clientX, e.clientY); const blk = over && over.closest && over.closest('#blocks > .blk');
    if (!blk || blk.dataset.id === xDrag.id || Math.abs(e.clientY - xDrag.y) < 6) return;
    xDrag.on = true; stopEdit(); xDrag.a = caretAt(xDrag.x, xDrag.y);
    if (!xDrag.a || !$('blocks').contains(xDrag.a.startContainer)) { const el = $('b-' + xDrag.id); const v = el && el.querySelector('.view'); if (v) { xDrag.a = document.createRange(); xDrag.a.setStart(v, e.clientY > xDrag.y ? 0 : v.childNodes.length); } }
  }
  const f = caretAt(e.clientX, e.clientY); if (!xDrag.a || !f || !$('blocks').contains(f.startContainer)) return;
  e.preventDefault(); try { getSelection().setBaseAndExtent(xDrag.a.startContainer, xDrag.a.startOffset, f.startContainer, f.startOffset); } catch (err) {}
}, true);
document.addEventListener('mouseup', e => { if (xDrag && xDrag.on) { e.stopPropagation(); xDrag.skipClick = true; setTimeout(() => { xDrag = null; }, 0); } else xDrag = null; }, true);
document.addEventListener('click', e => { if (xDrag && xDrag.skipClick) { e.stopPropagation(); e.preventDefault(); } }, true);
// pasted HTML with rendered math (from these notes, Claude, Wikipedia, …) → plain text with $LaTeX$
function htmlToTexText(html) {
  const d = document.createElement('div'); d.innerHTML = html;
  d.querySelectorAll('script,style,button,.more,.mks,.tools,.cmtinline').forEach(x => x.remove()); // no "⋯" / Copy button text
  for (const k of [...d.querySelectorAll('.katex, math')]) {
    if (!d.contains(k)) continue;
    const a = k.querySelector('annotation[encoding="application/x-tex"]'); let tex = a ? a.textContent.trim() : (k.getAttribute('alttext') || '').trim();
    { const w = tex.match(/^\{\\(?:display|text)style\s*([\s\S]*)\}$/); if (w) tex = w[1].trim(); } // Wikipedia wraps every formula in {\displaystyle …}
    if (!tex) continue; const disp = !!k.closest('.katex-display') || k.getAttribute('display') === 'block';
    (k.closest('.katex-display') || k).replaceWith(document.createTextNode(disp ? '\n$ ' + tex + ' $\n' : '$' + tex + '$'));
  }
  d.querySelectorAll('.katex-mathml').forEach(x => x.remove());
  d.querySelectorAll('.bh').forEach(h => [...h.children].forEach((c, i) => { if (i) c.prepend(' — '); }));
  d.querySelectorAll('br').forEach(x => x.replaceWith('\n'));
  // bold / italic from other sites keep their look as *bold* / _italic_ (Google Docs wraps everything in a <b style="font-weight:normal">)
  const BLK = 'p,div,li,ul,ol,h1,h2,h3,h4,h5,h6,tr,table,blockquote,pre';
  [...d.querySelectorAll('b,strong,i,em,span[style]')].reverse().forEach(x => {
    const st = (x.getAttribute('style') || '').replace(/\s/g, ''); const bold = /^(B|STRONG)$/.test(x.tagName) ? !/font-weight:(normal|[1-5]00)/.test(st) && !/^docs-internal/.test(x.id) : /font-weight:(bold|[6-9]00)/.test(st);
    const ital = /^(I|EM)$/.test(x.tagName) ? !/font-style:normal/.test(st) : /font-style:italic/.test(st);
    const t = x.textContent; if ((!bold && !ital) || !t.trim() || x.querySelector(BLK) || x.closest('pre,code,h1,h2,h3,h4,h5,h6,th')) return;
    const mk = bold ? '*' : '_'; const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0]; x.replaceWith(lead + mk + t.trim() + mk + trail);
  });
  // list items: "- item" / "1. item" on their own line (a <p> inside an <li> doesn't push the words onto a line of their own)
  d.querySelectorAll('li').forEach(li => { const f = li.firstElementChild; if (f && /^(P|DIV)$/.test(f.tagName) && !(li.firstChild.nodeType === 3 && li.firstChild.data.trim())) f.replaceWith(...f.childNodes); });
  d.querySelectorAll('li').forEach(li => { const ol = li.parentElement && li.parentElement.tagName === 'OL'; li.prepend('\n' + (ol ? ((+li.parentElement.getAttribute('start') || 1) + [...li.parentElement.children].filter(c => c.tagName === 'LI').indexOf(li)) + '. ' : '- ')); });
  d.querySelectorAll('p,div,ul,ol,h1,h2,h3,h4,h5,tr,blockquote,pre').forEach(x => { x.prepend('\n'); x.append('\n'); });
  d.querySelectorAll('td,th').forEach(x => { if (x.previousElementSibling) x.prepend(' | '); });
  return d.textContent.replace(/[​﻿]/g, '').split('\n').map(l => l.replace(/[ \t ]+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').replace(/^(-|\d+\.)\n+(?=\S)/gm, '$1 ');
}
// a formula (or notes with formulas) pasted INTO a formula that is open for editing: only the math goes in, without its $ … $,
// so it joins that formula instead of being dropped into the sentence or breaking the formula in two
function clipFormulaParts(cd) {
  const mk = RT.clipMarkup(cd); let s = mk != null ? mk : (cd.getData('text/plain') || '');
  if (mk == null) { const html = cd.getData('text/html') || ''; if (html && /katex|<math[\s>]|annotation/i.test(html)) { const t = htmlToTexText(html); if (t) s = t; } }
  s = s.replace(/\r/g, '').replace(/[\u200b\uFEFF]/g, '').trim(); if (!s) return [];
  const parts = []; const re = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$]+)\$/g; let i = 0, m;
  while ((m = re.exec(s))) { if (m.index > i) parts.push({ t: s.slice(i, m.index) }); parts.push({ m: (m[1] || m[2] || m[3] || m[4]).trim() }); i = re.lastIndex; }
  if (i < s.length) parts.push({ t: s.slice(i) });
  if (!parts.some(p => p.m != null)) return [{ m: s }]; // no delimiters: all of it is the formula
  return parts.filter(p => p.m != null ? p.m : p.t.trim());
}
function pasteIntoSrc(sp, cd) {
  const el = sp.closest('.rt'); const txt = clipFormulaParts(cd).filter(p => p.m != null).map(p => formulaSrc(p.m, C.wordsToTex(p.m))).join(' ').replace(/\s*\n\s*/g, ' ').trim(); // words around the copied formula stay out of the formula
  if (!txt) return;
  const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0); if (!sp.contains(r.startContainer) || !sp.contains(r.endContainer)) return;
  if (el) RT.push(el);
  const side = (a, b) => { const q = document.createRange(); q.selectNodeContents(sp); if (a) q.setEnd(r.startContainer, r.startOffset); else q.setStart(r.endContainer, r.endOffset); return q.toString(); };
  const pre = side(true), post = side(false), wd = /[\w\\)\]}'*^.]$/, ws = /^[\w\\(\[{]/;
  let ins = txt; if (pre && !/\s$/.test(pre) && wd.test(pre) && /^[\w\\]/.test(ins)) ins = ' ' + ins; if (post && !/^\s/.test(post) && ws.test(post) && /[\w)\]}']$/.test(ins)) ins = ins + ' ';
  r.deleteContents(); const tn = document.createTextNode(ins); r.insertNode(tn);
  const c = document.createRange(); c.setStartAfter(tn); c.collapse(true); s.removeAllRanges(); s.addRange(c); sp.normalize();
  if (el) { RT.fire(el, 'insertFromPaste'); RT.push(el); } RT.srcPrev();
}
document.addEventListener('paste', e => {
  const t = e.target, cd = e.clipboardData; if (!cd || !t || !t.closest) return;
  if ([...cd.items].some(i => i.type.startsWith('image/'))) return;
  { const sp = t.closest('.rt') && RT.curSrc(); if (sp && t.closest('.rt').contains(sp)) { e.preventDefault(); e.stopPropagation(); pasteIntoSrc(sp, cd); return; } }
  const field = t.closest('textarea,input'); const rt = !field && t.closest('.rt');
  if (!field && !rt) return;
  if (field && field.closest('.codeb')) return; // code is pasted exactly as copied
  if (field && RT.clipMarkup(cd) != null) return; // these notes pasted into a comment / the Ask box: their clean plain text, without button labels
  if (rt && (RT.clipMarkup(cd) != null || RT.isBlockClip(cd))) { // copied from these notes: the editor pastes it with its formatting
    const mk = RT.clipMarkup(cd); if (mk != null && /^```/m.test(mk) && pasteFenced(rt, mk)) { e.preventDefault(); e.stopPropagation(); }
    return; }
  // one copied formula arrives as $$…$$ (from the math editor, Claude, other sites): paste it inline as $…$
  { const pt = cd.getData('text/plain') || ''; const m = pt.match(/^\s*(?:\$\$([^$]+)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\))\s*$/);
    if (m && !(field && field.tagName === 'INPUT' && field.type && !/^(text|search)$/.test(field.type))) { e.preventDefault(); e.stopPropagation(); const v = '$' + (m[1] || m[2] || m[3]).trim().replace(/\s*\n\s*/g, ' ') + '$';
      if (rt) RT.insert(rt, v); else { field.setRangeText(v, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); } return; } }
  const html = cd.getData('text/html');
  if (!html || !/katex|<math[\s>]|annotation/i.test(html)) { // plain text: a $$…$$ in the middle of a sentence was meant inline; \( … \) / \[ … \] become $ … $
    let pt = (cd.getData('text/plain') || '').replace(/\r/g, '');
    // bold / italic / lists from another site (not code) keep their look
    if (rt && html && /<(b|strong|em|i|li)[\s>]/i.test(html) && !/<pre|<code|white-space:\s*pre/i.test(html)) { const h = htmlToTexText(html); const L = x => x.replace(/[^\p{L}]/gu, ''); if (h && h !== pt && L(h) && L(h) === L(pt)) pt = h; } // same words, with their formatting
    noAutoLink(rt, pt);
    if (rt && /^(```|#{1,3}[ \t]+\S)/m.test(pt) && pasteFenced(rt, pt)) { e.preventDefault(); e.stopPropagation(); return; }
    const v = pasteDelims(pt);
    if (v === (cd.getData('text/plain') || '')) return; e.preventDefault(); e.stopPropagation();
    if (rt) RT.insert(rt, v); else { field.setRangeText(v, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true })); } return;
  }
  if (field && field.type && !/^(text|search)$/.test(field.type) && field.tagName === 'INPUT') return;
  let txt = pasteDelims(htmlToTexText(html)); if (!txt) return; noAutoLink(rt, txt);
  { const one = txt.match(/^\s*\$\s+([^$]+?)\s+\$\s*$/); if (one) txt = '$' + one[1] + '$'; } // a single equation on its own pastes inline
  e.preventDefault(); e.stopPropagation();
  if (rt) { if (!(/^#{1,3}[ \t]+\S/m.test(txt) && pasteFenced(rt, txt))) RT.insert(rt, txt); return; }
  if (field.tagName === 'INPUT') txt = txt.replace(/\s*\n\s*/g, ' ');
  field.setRangeText(txt, field.selectionStart, field.selectionEnd, 'end'); field.dispatchEvent(new Event('input', { bubbles: true }));
}, true);
document.addEventListener('paste', e => {
  if (!state.docId) return;
  if (e.target && e.target.id === 'pasteCatcher' && window.__pastePend) { clearTimeout(window.__pastePend); window.__pastePend = 0; setTimeout(() => e.target.blur(), 0); }
  const items = e.clipboardData && [...e.clipboardData.items].filter(i => i.type.startsWith('image/'));
  if (items && items.length) {
    // a picture pasted into the Ask box, a comment / reply, the readings panel or a PDF card is not meant for the notes
    if (e.target.closest && e.target.closest('textarea,input,#rpanel,.cmt,.annpop')) { if (!(e.clipboardData.getData('text/plain') || '').trim()) { e.preventDefault(); toast('Images can’t be pasted here — paste them into the notes'); } return; }
    e.preventDefault();
    const after = state.editing || selIds().pop() || state.order[state.order.length - 1];
    const b = insertAfter(after, 'image', { img: { w: 75 } }, false); putImage(b.id, items[0].getAsFile()); return;
  }
  const inField = e.target.closest && e.target.closest('textarea,input');
  if (window.__pastePend) { clearTimeout(window.__pastePend); window.__pastePend = 0; }
  if (e.target.id === 'pasteCatcher') { setTimeout(() => e.target.blur(), 0); const cbs = clipBlocks(e.clipboardData); e.preventDefault(); if (cbs) pasteBlocks(selIds().pop(), cbs); return; }
  if (!inField && !(e.target.closest && e.target.closest('.rt'))) { const cbs = clipBlocks(e.clipboardData); const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (cbs || (state.clip && !t)) { e.preventDefault(); pasteBlocks(selIds().pop(), cbs || state.clip.blocks); } }
});
// pasted text: \( … \) → $…$; \[ … \], $$ … $$ and \begin{align} … \end{align} on their own lines → displayed $ … $; in a sentence → inline
function pasteDelims(pt) {
  const own = (s, off, x) => /(^|\n)[ \t]*$/.test(s.slice(0, off)) && /^[ \t]*(\n|$)/.test(s.slice(off + x.length)), one = a => a.trim().replace(/\s*\n\s*/g, ' '), put = (a, disp) => disp ? '$ ' + one(a) + ' $' : '$' + one(a) + '$';
  let v = String(pt || '').replace(/(^|\n)([ \t]*)\\begin\{(equation|align|gather|multline|eqnarray)(\*?)\}([\s\S]+?)\\end\{\3\4\}(?=[ \t]*(?:\n|$))/g, (x, p, ind, env, st, a, off, s) => (s.slice(0, off).match(/\$/g) || []).length % 2 ? x : p + put(/^(align|eqnarray)$/.test(env) ? '\\begin{aligned}' + a + '\\end{aligned}' : /^(gather|multline)$/.test(env) ? '\\begin{gathered}' + a + '\\end{gathered}' : a.replace(/\\label\{[^}]*\}/g, ''), true))
    .replace(/\$\$((?:(?!\n\s*\n)[^$])+?)\$\$/g, (x, a, off, s) => a.includes('\n') ? put(a, own(s, off, x)) : x)
    .replace(/\\\[([\s\S]+?)\\\]/g, (x, a, off, s) => put(a, own(s, off, x))).replace(/\\\(([\s\S]+?)\\\)/g, (x, a) => put(a));
  return v.split('\n').map(l => /^\s*\$\$[^$]+\$\$\s*$/.test(l) ? l : l.replace(/\$\$([^$\n]+)\$\$/g, (x, a) => '$' + a.trim() + '$')).join('\n');
}
// "Figure 1", "Theorem 3" … in text pasted from elsewhere are that source's numbering: don't turn them into links to these notes
function noAutoLink(rt, txt) {
  const id = state.editing; if (!rt || !id || !txt) return; const set = (state.noLink = state.noLink || {})[id] = (state.noLink[id] || new Set()); let m;
  const re = /(theorem|thm|definition|defn|def|proposition|prop|lemma|lem|corollary|cor|example|ex|exercise|conjecture|figure|fig)\.?\s?(\d+)\b/gi; while ((m = re.exec(txt))) set.add(((REFWORDS[m[1].toLowerCase()] || m[1]) + ' ' + m[2]).toLowerCase());
  const r2 = /(?:eq\.?|eqn\.?|equation)\s?\((\d+)\)/gi; while ((m = r2.exec(txt))) set.add('(' + m[1] + ')');
}
// text with ``` fences or # headings pasted while typing: the words go in here, each fenced piece or heading becomes a block of its own after this one
function pasteFenced(rt, text) {
  const id = state.editing; const b = id && state.blocks.get(id); const el = id && $('b-' + id);
  if (!b || !el || !el.contains(rt) || rt.dataset.single || b.type === 'code') return false;
  const re = b.type === 'p' ? /^```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```[ \t]*$|^(#{1,3})[ \t]+(\S.*?)[ \t]*#*$/gm : /^```([\w+#.-]*)[ \t]*\n([\s\S]*?)\n?```[ \t]*$/gm; const parts = []; let i = 0, m;
  while ((m = re.exec(text))) { parts.push({ t: text.slice(i, m.index) }); parts.push(m[3] ? { h: m[3].length, title: m[4] } : { code: m[2], lang: m[1] }); i = re.lastIndex; }
  if (!parts.length) return false; parts.push({ t: text.slice(i) });
  const first = parts.shift().t.replace(/\s+$/, ''); if (first) RT.insert(rt, first);
  const specs = parts.map(p => p.code != null ? { type: 'code', text: p.code, lang: (p.lang || 'text').toLowerCase() } : p.h ? { type: 'h' + p.h, text: p.title.replace(/^\*+|\*+$/g, '') } : p.t.trim() ? { type: 'p', text: p.t.trim() } : null).filter(Boolean);
  const empty = !first && b.type === 'p' && !RT.clipNorm(RT.ser(rt));
  stopEdit(); setSel(oneStep('paste', () => { const made = insertBlocksAfter(id, specs, 'paste'); if (empty) dropBlock(id); return made; }));
  return true;
}
// copied blocks pasted while typing in a block: an empty block is replaced by them, otherwise they go right after it; a single paragraph pastes inline
function pasteBlocksInto(d, bs) {
  const id = state.editing; const b = id && state.blocks.get(id); bs = bs || (state.clip && state.clip.blocks); if (!b || !bs || !bs.length) return false;
  if (bs.length === 1 && bs[0].type === 'p') { RT.insert(d, String(bs[0].text || '').replace(/\s+$/, '')); return true; } // one text block pastes inline, into this block
  const empty = !RT.clipNorm(RT.ser(d)) && b.type === 'p';
  stopEdit(); oneStep('paste', () => { pasteBlocks(id, bs); if (empty) { const keep = selIds(); dropBlock(id); setSel(keep); } });
  return true;
}

// ---------------------------------------------------------------- view filter + find & replace
const VIEWS = { all: 'Everything', main: 'Without asides', results: 'Results only', marked: 'Marked only' };
function setView(v) { state.view = v; if (state.editing) stopEdit(); renderAll(); $('viewNote').hidden = v === 'all'; $('viewNote').firstElementChild.textContent = 'Showing ' + VIEWS[v].toLowerCase(); }
$('viewNote').addEventListener('click', e => { if (e.target.closest('button')) setView('all'); });
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => setView(b.dataset.view));
function openFind(focusId) {
  // the words you selected become the search (read before the block closes: closing it re-renders and loses the selection)
  let sel = ''; const ae = document.activeElement;
  if (typeof focusId !== 'string') { try { if (ae && ae.setSelectionRange && typeof ae.value === 'string' && ae.selectionEnd > ae.selectionStart && ae.closest('#blocks')) sel = ae.value.slice(ae.selectionStart, ae.selectionEnd); else if (window.getSelection) sel = getSelection().toString(); } catch (e) {} }
  if ($('findbar').hidden || state.editing) state.find.ret = state.editing ? { id: state.editing, caret: state.field && RT.is(state.field) ? state.field.selectionStart : null } : (ae && ae !== document.body && !ae.closest('#findbar') ? { el: ae } : null);
  if (state.editing) stopEdit();
  $('findbar').hidden = false; const f = $('findIn'); f.focus();
  if (sel && sel.trim() && sel.length < 60 && !/\n/.test(sel)) { f.value = sel.trim(); } f.select();
  runFind();
  // opened from a search result: start at the match in that block, not the first one in the notes
  if (typeof focusId === 'string') { const i = state.find.hits.findIndex(x => x.id === focusId); if (i >= 0) { state.find.i = i; $('fcount').textContent = (i + 1) + ' of ' + state.find.hits.length; showFindCur(); } }
}
function closeFind() {
  const ret = state.find.ret; state.find.ret = null; const ae = document.activeElement;
  if (ret && (!ae || ae === document.body || ae.closest('#findbar'))) setTimeout(() => { if (ret.id && state.blocks.has(ret.id) && !state.editing) startEdit(ret.id, ret.caret != null ? { caret: ret.caret } : {}); else if (ret.el && ret.el.isConnected) ret.el.focus({ preventScroll: true }); }, 0); // back where you were
  closeFind0();
}
function closeFind0() { $('findbar').hidden = true; state.find.q = ''; state.find.hits = []; document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found')); document.querySelectorAll('mark.findhit').forEach(m => m.replaceWith(document.createTextNode(m.textContent))); document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur')); }
function fieldsOf(b) { const lab = (v) => v.replace(/@\[([^\]]+)\]/g, (m, id) => (state.nums[id] || {}).label || m); const f = [['text', lab(b.text || '')], ['title', lab(b.title || '')]]; if (b.img) f.push(['cap', b.img.cap || '']); if (b.ink) f.push(['inkcap', b.ink.cap || '']); if (b.rows) b.rows.forEach((r, i) => r.forEach((c, j) => f.push(['cell:' + i + ',' + j, c || '']))); return f; }
function runFind(keep) {
  const q = $('findIn').value; state.find.q = q; const cs = state.find.cs;
  document.querySelectorAll('.blk.found').forEach(b => b.classList.remove('found'));
  document.querySelectorAll('mark.findhit').forEach(m => m.replaceWith(document.createTextNode(m.textContent))); document.querySelectorAll('.katex.findmath').forEach(k => k.classList.remove('findmath', 'cur'));
  const hits = [];
  if (q) for (const b of ordered()) for (const [fld, val] of fieldsOf(b)) { const hay = cs ? val : val.toLowerCase(), nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); while (i >= 0) { hits.push({ id: b.id, fld, i }); i = hay.indexOf(nd, i + nd.length); } }
  state.find.hits = hits; if (!keep || state.find.i >= hits.length) state.find.i = hits.length ? 0 : -1;
  const ids = new Set(hits.map(h => h.id));
  for (const id of ids) { const el = $('b-' + id); if (!el) continue; el.classList.add('found'); markText(el.querySelector('.view'), q, cs); markFoundMath(el, state.blocks.get(id), hits.filter(h => h.id === id), q); }
  $('fcount').textContent = q ? (hits.length ? (state.find.i + 1) + ' of ' + hits.length : 'No matches') : '';
  showFindCur();
}
// source ranges of the formulas in a text, in reading order (each one is one rendered formula)
function mathSpans(src) { return C.mathRanges(String(src || '')).map(m => [m.a, m.b]); }
// matches inside formulas: highlight the whole formula (the text inside rendered math can't be marked letter by letter)
function markFoundMath(el, b, hits, q) {
  if (!b || !el) return; const view = el.querySelector('.view'); if (!view) return;
  const tops = (root) => root ? [...root.querySelectorAll('.katex')].filter(k => !k.parentElement.closest('.katex')) : [];
  const tag = (k, h) => { k.classList.add('findmath'); h.mel = k; };
  if (b.type === 'math') { const ks = tops(view); hits.forEach(h => { if (ks[0]) tag(ks[0], h); }); return; }
  for (const [fld, root] of [['text', b.type === 'box' ? view.querySelector('.bb') : view], ['title', view.querySelector('.bt')]]) {
    const src = fld === 'text' ? (b.text || '') : (b.title || ''); const hs = hits.filter(h => h.fld === fld); if (!hs.length || !root) continue;
    let ks = tops(root); if (fld === 'text' && b.type === 'box') ks = ks.filter(k => !k.closest('.bh'));
    const sp = mathSpans(src);
    for (const h of hs) { const j = sp.findIndex(([a, e]) => h.i < e && h.i + q.length > a); if (j >= 0 && ks[j]) tag(ks[j], h); }
  }
}
function markText(root, q, cs) {
  if (!root || !q) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex,script,style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  for (const n of nodes) {
    const t = n.nodeValue; const hay = cs ? t : t.toLowerCase(); const nd = cs ? q : q.toLowerCase(); let i = hay.indexOf(nd); if (i < 0) continue;
    const frag = document.createDocumentFragment(); let last = 0;
    while (i >= 0) { frag.appendChild(document.createTextNode(t.slice(last, i))); const m = document.createElement('mark'); m.className = 'findhit'; m.textContent = t.slice(i, i + q.length); frag.appendChild(m); last = i + q.length; i = hay.indexOf(nd, last); }
    frag.appendChild(document.createTextNode(t.slice(last))); n.replaceWith(frag);
  }
}
function showFindCur() {
  document.querySelectorAll('mark.findhit.cur,.katex.findmath.cur').forEach(m => m.classList.remove('cur'));
  const h = state.find.hits[state.find.i]; if (!h) return;
  const el = $('b-' + h.id); if (!el) return;
  if (el.classList.contains('hidden-by-view')) { setView('all'); return; }
  if (Extras.reveal(h.id)) return; // (opening it draws the page and comes back here)
  if (h.mel && h.mel.isConnected) { h.mel.classList.add('cur'); h.mel.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  const before = state.find.hits.slice(0, state.find.i).filter(x => x.id === h.id && !x.mel).length;
  const ms = el.querySelectorAll('mark.findhit'); const m = ms[Math.min(before, ms.length - 1)];
  if (m) m.classList.add('cur');
  (m || el).scrollIntoView({ block: 'center', behavior: 'smooth' });
}
function stepFind(d) { const n = state.find.hits.length; if (!n) return; state.find.i = (state.find.i + d + n) % n; $('fcount').textContent = (state.find.i + 1) + ' of ' + n; showFindCur(); }
function replaceIn(b, fld, i, len, rep) {
  // i is where the match is in the text as find sees it — with each @[id] shown as its label ("Theorem 3"): map it back to the stored text
  // (a match inside a label is left alone); the replacement goes in literally ("$x$" stays "$x$")
  const set = (v) => { if ((fld === 'text' || fld === 'title') && v.includes('@[')) { let acc = 0, before = 0, bad = false; v.replace(/@\[([^\]]+)\]/g, (m, id, at) => { const lab = (state.nums[id] || {}).label || m; const a = at + acc; if (a < i + len && a + lab.length > i) bad = true; else if (a + lab.length <= i) before += lab.length - m.length; acc += lab.length - m.length; return m; });
      if (bad) return v; i = i - before; } return v.slice(0, i) + rep + v.slice(i + len); };
  if (fld === 'text' || fld === 'title') b[fld] = set(b[fld] || '');
  else if (fld === 'cap') b.img.cap = set(b.img.cap || '');
  else if (fld === 'inkcap') b.ink.cap = set(b.ink.cap || '');
  else if (fld.startsWith('cell:')) { const [r, c] = fld.slice(5).split(',').map(Number); b.rows[r][c] = set(b.rows[r][c] || ''); }
}
function doReplace(all) {
  const q = state.find.q; if (!q) return; const rep = $('replIn').value;
  const hits = all ? state.find.hits.slice() : [state.find.hits[state.find.i]].filter(Boolean);
  if (!hits.length) return;
  const ids = [...new Set(hits.map(h => h.id))];
  change(all ? 'replace all' : 'replace', ids, () => { for (const h of hits.slice().sort((a, b) => b.i - a.i)) { const b = state.blocks.get(h.id); replaceIn(b, h.fld, h.i, q.length, rep); } ids.forEach(id => Store.saveBlock(state.docId, state.blocks.get(id), 0)); });
  renderAll(); toast(all ? 'Replaced ' + hits.length : 'Replaced 1');
}
$('fClose').onclick = closeFind;
$('findIn').addEventListener('input', () => runFind());
$('findIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); stepFind(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); });
$('replIn').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); doReplace(e.metaKey || e.ctrlKey); } if (e.key === 'Escape') closeFind(); });
$('findbar').addEventListener('keydown', e => { if (e.key === 'Escape' && !e.target.closest('#findIn,#replIn')) closeFind(); }); // Esc on its buttons too
$('fPrev').onclick = () => stepFind(-1); $('fNext').onclick = () => stepFind(1);
$('fCase').onclick = () => { state.find.cs = !state.find.cs; $('fCase').setAttribute('aria-pressed', state.find.cs); runFind(); };
$('fRepl').onclick = () => doReplace(false); $('fReplAll').onclick = () => doReplace(true);

// ---------------------------------------------------------------- formatting + toolbar
function format(kind) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (kind === 'undo') { if (f && document.activeElement === f) { if (RT.is(f)) RT.undo(f, -1); else document.execCommand('undo'); } else undo(); return; }
  if (kind === 'redo') { if (f && document.activeElement === f) { if (RT.is(f)) RT.undo(f, 1); else document.execCommand('redo'); } else redo(); return; }
  if (kind === 'ul' || kind === 'ol' || kind === 'task') {
    if (f && RT.is(f)) { RT.list(f, kind); return; }
    const ids = selIds().filter(id => { const b = state.blocks.get(id); return b && (b.type === 'p' || b.type === 'box'); });
    if (!ids.length) { toast('Click into a text block (or select blocks) first'); return; }
    change(kind === 'ul' ? 'bullets' : kind === 'task' ? 'check-off list' : 'numbered list', ids, () => { for (const id of ids) { const b = state.blocks.get(id); const lines = String(b.text || '').split('\n'); const re = kind === 'ul' ? /^[ ]*[-•◦▪]\s/ : kind === 'task' ? /^[ ]*[☐☑]\s/ : /^[ ]*\d+[.)]\s/; const ne_ = lines.filter(l => l.trim()); const all = ne_.length > 0 && ne_.every(l => re.test(l)); let n = 0;
      b.text = lines.map(l => { if (!l.trim()) return l; const ind = l.match(/^ */)[0]; const body = l.replace(/^ *(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/, '').replace(/^ */, ''); if (all) return ind + body; n++; return ind + (kind === 'ul' ? '• ' : kind === 'task' ? '☐ ' : n + '. ') + body; }).join('\n'); Store.saveBlock(state.docId, b, 0); } });
    renderAll(); return;
  }
  if (kind === 'comment') {
    const sel = window.getSelection(); let quote = '', bid = state.editing || selIds()[0];
    if (f && f.selectionEnd > f.selectionStart) quote = f.value.slice(f.selectionStart, f.selectionEnd);
    let span = null;
    if (!(f && f.selectionEnd > f.selectionStart) && sel && !sel.isCollapsed) { const list = selBlocks(sel); if (list.length) { quote = list.map(x => x.q).join(' … '); bid = list[0].id; if (list.length > 1) span = list.map(x => ({ b: x.id, q: x.q })); } }
    if (!bid) { toast('Click into a block (or select text in it) to comment'); return; }
    addComment(bid, quote.trim(), '', 'me', span); return;
  }
  if (!f || f.tagName === 'SELECT') {
    const sel = window.getSelection(); const sb = selBlock(sel); const blk = sb && sb.blk;
    const many = kind !== 'ref' && sel && !sel.isCollapsed ? selBlocks(sel) : [];
    const isCode = x => { const b = state.blocks.get(x.id); return !!(b && b.type === 'code'); };
    if (many.length > 1 || (many.length === 1 && isCode(many[0]))) { // a selection over several blocks (or in a code block): apply it in each
      const jobs = many.map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b);
      // code blocks keep their highlights beside the code (b.hls), never as marks typed into it (Nov 26, user: "highlighting ... is buggy ... when involving code blocks")
      const code = kind === 'hl' ? jobs.filter(j => j.b.type === 'code').map(j => ({ b: j.b, spans: codeSpans(j.x.blk, j.x.range) })).filter(j => j.spans.length) : [];
      const tx = jobs.filter(j => j.b.type !== 'code'); tx.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); });
      const ok = tx.filter(j => j.sp && j.sp.e > j.sp.s);
      if (ok.length || code.length) {
        const w = wrapFor(kind), c = state.hlColor;
        ok.forEach(j => { const mid = j.b.text.slice(j.sp.s, j.sp.e); j.mid = mid; j.bare = kind === 'hl' ? mid.replace(/==(\{[a-z]+\})?/g, '') : mid; j.out = wrapLines(kind, w, j.bare); });
        // the same highlight again over everything selected → it comes off; otherwise all of it gets the highlight
        const off = kind === 'hl' && ok.every(j => j.out === j.mid) && code.every(j => codeCovered(j.b, j.spans, c));
        change('format', ok.concat(code).map(j => j.b.id), () => {
          for (const j of ok) { const out = off ? j.bare : j.out; if (out !== j.mid) { j.b.text = j.b.text.slice(0, j.sp.s) + out + j.b.text.slice(j.sp.e); Store.saveBlock(state.docId, j.b, 0); } }
          for (const j of code) { setCodeHl(j.b, j.spans, c, !off); Store.saveBlock(state.docId, j.b, 0); }
        }); sel.removeAllRanges(); renderAll(); return;
      }
      if (jobs.some(j => j.b.type === 'code')) { toast(kind === 'hl' ? 'Select some code to highlight' : 'Code keeps its own look — only highlighting works on code'); return; }
    }
    if (blk && !sel.isCollapsed) {
      const b = state.blocks.get(blk.dataset.id);
      if (b && b.type === 'code' && kind !== 'ref') { toast('Code keeps its own look — only highlighting works on code'); return; } // never type marks into code
      const sp = kind !== 'ref' && b && srcSpanOf(b, sb.body, sb.range);
      if (sp && sp.e > sp.s) {
        const w = wrapFor(kind); let mid = b.text.slice(sp.s, sp.e), out = wrapLines(kind, w, mid);
        if (kind === 'sup' || kind === 'sub') { // already a superscript / subscript → ⌘. again takes it back to normal text (Google Docs)
          const c = kind === 'sup' ? '^' : '~', pre = b.text.slice(0, sp.s), post = b.text.slice(sp.e);
          const m = (pre.endsWith(c + '{') && post.startsWith('}' + c)) ? 2 : (pre.endsWith(c) && post.startsWith(c) && pre.slice(-2, -1) !== c) ? 1 : 0;
          if (m) { change('format', [b.id], () => { b.text = pre.slice(0, -m) + mid + post.slice(m); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); return; }
        }
        if (kind === 'hl' && sp.hl.length) {
          const bare = mid.replace(/==(\{[a-z]+\})?/g, '');
          // the same highlight again → remove it; otherwise recolour / merge into one highlight
          const again = wrapLines(kind, w, bare); out = again === mid ? bare : again;
        }
        change('format', [b.id], () => { b.text = b.text.slice(0, sp.s) + out + b.text.slice(sp.e); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); return;
      }
      const txt = sel.toString().trim();
      const k = (b.text || '').indexOf(txt);
      if (k >= 0 && txt && kind !== 'ref') { const w = wrapFor(kind); change('format', [b.id], () => { b.text = b.text.slice(0, k) + wrapLines(kind, w, txt) + b.text.slice(k + txt.length); Store.saveBlock(state.docId, b, 0); }); sel.removeAllRanges(); renderAll(); return; }
      toast('Click into the block, select the words, then format'); return;
    }
    toast('Click into a block first'); return;
  }
  if (kind === 'hl' && f.classList && f.classList.contains('ip-code')) {
    const b = state.blocks.get(state.editing); if (!b) return;
    const spans = codeLineSpans(f.value, f.selectionStart, f.selectionEnd); if (!spans.length) { toast('Select some code to highlight'); return; }
    const c = state.hlColor, tmp = { text: f.value, hls: b.hls }; setCodeHl(tmp, spans, c, !codeCovered(tmp, spans, c));
    change('highlight', [b.id], () => { if (tmp.hls) b.hls = tmp.hls; else delete b.hls; Store.saveBlock(state.docId, b, 0); }); codeHl(f); return;
  }
  if (RT.is(f) && kind !== 'ref') { RT.format(f, kind); return; }
  if (kind === 'ref') { typeText(f, (f.selectionStart > 0 && !/\s/.test(f.value[f.selectionStart - 1]) ? ' ' : '') + '@'); autoComplete(f); return; }
  const w = wrapFor(kind);
  const s = f.selectionStart, en = f.selectionEnd; const sel = f.value.slice(s, en);
  typeText(f, w[0] + sel + w[1]);
  if (!sel) f.setSelectionRange(s + w[0].length, s + w[0].length);
}
// text colour / size: menu of swatches and sizes; works while typing in a block or on words selected in the notes
const STY_LIST = [['', 'Default'], ['red', 'Red'], ['orange', 'Orange'], ['green', 'Green'], ['teal', 'Teal'], ['blue', 'Blue'], ['purple', 'Purple'], ['pink', 'Pink'], ['gray', 'Gray']];
function styleItems() {
  return STY_LIST.map(([c, n]) => ({ html: '<span class="dot" style="background:' + (STY_HEX[c] || 'var(--ink)') + '"></span> ' + n, fn: () => applyStyle({ c }) }))
    .concat([{ sep: 1 }, { html: '<span style="font-size:12px">Small</span>', fn: () => applyStyle({ s: 'sm' }) }, { html: 'Normal', fn: () => applyStyle({ s: '' }) }, { html: '<span style="font-size:17px">Large</span>', fn: () => applyStyle({ s: 'lg' }) }, { html: '<span style="font-size:20px">Huge</span>', fn: () => applyStyle({ s: 'xl' }) },
      { sep: 1 }, { html: 'Clear colour and size', fn: () => applyStyle({ clear: true }) }]);
}
function applyStyle(o) {
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (f && RT.is(f)) { RT.style(f, o); return; }
  const sel = window.getSelection(); const spec = [o.c ? 'c=' + o.c : '', o.s ? 's=' + o.s : ''].filter(Boolean).join(',');
  const jobs = sel && !sel.isCollapsed ? selBlocks(sel).map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b) : [];
  jobs.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); }); const ok = jobs.filter(j => j.sp && j.sp.e > j.sp.s);
  if (!ok.length) { toast('Select some words first (or click into a block and select them)'); return; }
  const strip = (t) => { const opens = (t.match(/%%\{[^}]*\}/g) || []).length, closes = (t.replace(/%%\{[^}]*\}/g, '').match(/%%/g) || []).length; return opens === closes ? t.replace(/%%\{[^}]*\}|%%/g, '') : t; };
  change('text style', ok.map(j => j.b.id), () => { for (const { b, sp } of ok) { const mid = b.text.slice(sp.s, sp.e); b.text = b.text.slice(0, sp.s) + (o.clear || !spec ? strip(mid) : wrapLines('sty', ['%%{' + spec + '}', '%%'], mid)) + b.text.slice(sp.e); Store.saveBlock(state.docId, b, 0); } });
  sel.removeAllRanges(); renderAll();
}
// words selected in the notes while just reading (no block open): Backspace / Delete deletes them (Nov 10, user: "when I highlight I
// don't understand why I can't just delete"). A block selected completely, in a selection over several blocks, goes; the rest is trimmed.
function deleteSelText(sel) {
  const jobs = selBlocks(sel).map(x => ({ b: state.blocks.get(x.id), x })).filter(j => j.b && typeof j.b.text === 'string' && /^(p|h1|h2|h3|box)$/.test(j.b.type));
  jobs.forEach(j => { j.sp = srcSpanOf(j.b, j.x.body, j.x.range); }); const ok = jobs.filter(j => j.sp && j.sp.e > j.sp.s); if (!ok.length) return false;
  const rm = new Set(ok.length > 1 ? ok.filter(j => j.sp.s === 0 && j.sp.e >= j.b.text.replace(/\s+$/, '').length).map(j => j.b.id) : []);
  if (rm.size === state.order.length) rm.delete(ok[0].b.id);
  change('delete text', ok.map(j => j.b.id), () => { for (const j of ok) { if (rm.has(j.b.id)) { state.blocks.delete(j.b.id); Store.deleteBlock(state.docId, j.b.id); } else { j.b.text = j.b.text.slice(0, j.sp.s).replace(/[ \t]+$/, ' ') + j.b.text.slice(j.sp.e).replace(/^[ \t]+/, j.sp.s > 0 && /\S$/.test(j.b.text.slice(0, j.sp.s)) ? '' : ''); j.b.text = j.b.text.replace(/ {2,}/g, ' '); j.b.updated = now(); Store.saveBlock(state.docId, j.b, 0); } } });
  sortOrder(); sel.removeAllRanges(); renderAll(); toast('Deleted', 'Undo', undo); return true;
}
// ^x^ for a plain superscript, ^{a b}^ when it has spaces (or ~ ^ $) in it
function scriptWrap(kind, w, mid) { if ((kind === 'sup' || kind === 'sub') && !/[\s~^${}]/.test(mid)) { const c = kind === 'sup' ? '^' : '~'; return c + mid + c; } return w[0] + mid + w[1]; }
// formatting over several lines (bullets, numbered lines, line breaks): every line gets its own pair of marks, after its bullet or number,
// because a mark can't run from one line into the next (Nov 26, user: "highlighting across bullet point is buggy")
const LINE_MK = /^[ \t ]*(?:(?:[-*+•◦▪☐☑]|\d+[.)])[ \t ]+)?/;
function wrapLines(kind, w, mid) {
  if (mid.indexOf('\n') < 0) return scriptWrap(kind, w, mid);
  return mid.split('\n').map((l, i) => {
    const lead = (l.match(i ? LINE_MK : /^[ \t ]*/) || [''])[0], tail = (l.slice(lead.length).match(/[ \t ]*$/) || [''])[0];
    const body = l.slice(lead.length, l.length - tail.length);
    if (!body || /^(```|\$\$)/.test(body)) return l;
    return lead + scriptWrap(kind, w, body) + tail;
  }).join('\n');
}
// ---- highlights in code blocks: kept beside the code as {q: the highlighted text, at: where it was, c: colour}, found again by text,
// so they follow the code when lines are added above them
function codeMarks(t, hls) {
  t = String(t || ''); const out = [];
  for (const h of hls || []) {
    if (!h || !h.q) continue; let best = -1;
    for (let k = t.indexOf(h.q); k >= 0; k = t.indexOf(h.q, k + 1)) if (best < 0 || Math.abs(k - (h.at || 0)) < Math.abs(best - (h.at || 0))) best = k;
    if (best >= 0) out.push([best, best + h.q.length, /^[a-z]+$/.test(h.c || '') ? h.c : 'yellow']);
  }
  out.sort((a, b) => a[0] - b[0]); const M = [];
  for (const m of out) { const p = M[M.length - 1]; if (p && m[0] < p[1]) { if (m[1] > p[1]) M.push([p[1], m[1], m[2]]); } else M.push(m); } // never overlapping
  return M;
}
// one span per line, without the indent or trailing spaces (like a code editor's highlight)
function codeLineSpans(t, s, e) {
  t = String(t || ''); const out = []; let i = Math.max(0, s); e = Math.min(t.length, e);
  while (i < e) { let j = t.indexOf('\n', i); if (j < 0 || j > e) j = e; let a = i, z = j; while (a < z && /\s/.test(t[a])) a++; while (z > a && /\s/.test(t[z - 1])) z--; if (z > a) out.push([a, z]); i = j + 1; }
  return out;
}
// the selected part of a code block in the reading view, as character spans of its code
function codeSpans(blk, range) {
  const b = state.blocks.get(blk.dataset.id); const pre = blk.querySelector('.slot .view .codeb pre'); if (!b || !pre || !b.text) return [];
  const pr = document.createRange(); pr.selectNodeContents(pre);
  if (range.compareBoundaryPoints(Range.END_TO_START, pr) >= 0 || range.compareBoundaryPoints(Range.START_TO_END, pr) <= 0) return [];
  const r = range.cloneRange();
  if (r.compareBoundaryPoints(Range.START_TO_START, pr) < 0) r.setStart(pr.startContainer, pr.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, pr) > 0) r.setEnd(pr.endContainer, pr.endOffset);
  const off = (n, o) => { const x = document.createRange(); x.setStart(pre, 0); x.setEnd(n, o); return x.toString().length; };
  return codeLineSpans(b.text, off(r.startContainer, r.startOffset), off(r.endContainer, r.endOffset));
}
function codeCovered(b, spans, c) {
  const R = codeMarks(b.text, b.hls).filter(m => m[2] === c);
  return spans.every(([s, e]) => { let p = s; for (const m of R) if (m[0] <= p && m[1] > p) p = m[1]; return p >= e; });
}
// add (on) or take off the highlight over these spans; other highlights there are cut back
function setCodeHl(b, spans, c, on) {
  const t = String(b.text || ''); let R = codeMarks(t, b.hls);
  for (const [s, e] of spans) {
    const N = []; for (const m of R) { if (m[1] <= s || m[0] >= e) { N.push(m); continue; } if (m[0] < s) N.push([m[0], s, m[2]]); if (m[1] > e) N.push([e, m[1], m[2]]); }
    R = N; if (on) R.push([s, e, c]);
  }
  R.sort((a, b) => a[0] - b[0]); const M = [];
  for (const m of R) { const p = M[M.length - 1]; if (p && p[2] === m[2] && m[0] <= p[1]) p[1] = Math.max(p[1], m[1]); else M.push(m.slice()); }
  const hls = M.filter(m => t.slice(m[0], m[1]).trim()).map(([s, e, col]) => ({ q: t.slice(s, e), at: s, c: col }));
  if (hls.length) b.hls = hls; else delete b.hls;
}
// highlight.js's coloured code with the block's highlights drawn in as <mark>s
function markCode(html, t, hls) {
  const R = codeMarks(t, hls); if (!R.length) return html;
  const d = document.createElement('div'); d.innerHTML = html;
  const tn = []; const wk = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); let n, p = 0;
  while ((n = wk.nextNode())) { tn.push([n, p]); p += n.data.length; }
  for (const [node, at] of tn) {
    const L = node.data.length, segs = R.filter(m => m[0] < at + L && m[1] > at); if (!segs.length) continue;
    const f = document.createDocumentFragment(); let q = 0;
    for (const [s, e, c] of segs) {
      const a = Math.max(0, s - at), z = Math.min(L, e - at);
      if (a > q) f.appendChild(document.createTextNode(node.data.slice(q, a)));
      const m = document.createElement('mark'); m.className = 'hl hl-' + c; m.textContent = node.data.slice(a, z); f.appendChild(m); q = z;
    }
    if (q < L) f.appendChild(document.createTextNode(node.data.slice(q)));
    node.parentNode.replaceChild(f, node);
  }
  return d.innerHTML;
}
function wrapFor(kind) {
  const c = state.hlColor;
  return { sup: ['^{', '}^'], sub: ['~{', '}~'], bold: ['*', '*'], italic: ['_', '_'], underline: ['__', '__'], hl: [c === 'yellow' ? '==' : '=={' + c + '}', '=='], math: ['$', '$'], code: ['`', '`'], ask: ['??', '??'] }[kind] || ['', ''];
}
function hlItems() { return ['yellow', 'green', 'pink', 'blue'].map(c => ({ html: '<span class="dot hl-' + c + '"></span> ' + c[0].toUpperCase() + c.slice(1), on: state.hlColor === c, fn: () => { state.hlColor = c; lsSet('nb.hl', c); SelBub.paint(); format('hl'); } })); }
$('fmtbar').addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
$('fmtbar').addEventListener('click', e => {
  const b = e.target.closest('[data-f]'); if (!b) return; const k = b.dataset.f;
  if (k === 'ask') { askHere(); return; }
  if (k === 'more') { openMenu(b, moreFormat()); return; }
  if (k === 'insert') { openInsertMenu(b, state.editing || state.order[state.order.length - 1]); return; }
  format(k); SelBub.soon(0);
});
function moreFormat() {
  const f = (kind, html, key) => ({ html: html + (key ? '<small class="key">' + key + '</small>' : ''), fn: () => format(kind) });
  return [f('underline', 'Underline', KEY + 'U'), { html: 'Highlight colour', sub: hlItems }, { html: 'Text colour and size', sub: styleItems },
    f('sup', 'Superscript', KEY + '.'), f('sub', 'Subscript', KEY + ','), f('code', 'Code', '`code`'), { sep: 1 },
    f('ul', 'Bulleted list', KEY + SHIFT + '8'), f('ol', 'Numbered list', KEY + SHIFT + '7'), f('task', 'Checklist', KEY + SHIFT + '9'), { sep: 1 },
    { html: 'Symbols<small class="key">' + KEY + ';</small>', fn: openPalette }, f('ref', 'Link to a result', '@'), { html: 'Mark<small class="key">' + KEY + SHIFT + 'K</small>', sub: () => markItems() }];
}
// ---------------------------------------------------------------- menus / popups
function closePops(keepMenu) { document.querySelectorAll('.pop' + (keepMenu ? '.ac' : '')).forEach(p => p.remove()); if (!keepMenu) document.querySelectorAll('.menu').forEach(p => p.remove()); state.ac = null; }
// where a menu or popup hangs: the button it was opened from; else the selected words, the block you're in, or the ⋯ button
function popRect(anchor) {
  const ok = r => r && (r.width || r.height || !anchor || !anchor.nodeType) && r.bottom > 0 && r.top < innerHeight ? r : null;
  if (anchor) { const r = ok(anchor.getBoundingClientRect()); if (r && (!anchor.nodeType || anchor.isConnected)) return r; }
  const s = getSelection(); if (s && s.rangeCount && $('blocks').contains(s.anchorNode)) { const r = s.getRangeAt(0).getBoundingClientRect(); if ((r.width || r.height) && r.bottom > 0 && r.top < innerHeight) return r; }
  const el = $('b-' + (state.editing || selIds()[0])); if (el) { const r = el.getBoundingClientRect(), top = Math.max(60, r.top), bottom = Math.min(top + 30, innerHeight); if (r.bottom > 60 && r.top < innerHeight) return { left: r.left + 40, right: r.right, top, bottom, width: 1, height: 1 }; }
  return $('barMore').getBoundingClientRect();
}
// below the anchor when it fits, else above, else on the roomier side with its own scrolling; never past an edge of the window
function placePop(m, r) {
  m.style.maxHeight = ''; const vv = window.visualViewport, H = vv ? vv.offsetTop + vv.height : innerHeight, w = m.offsetWidth, h = m.offsetHeight, under = H - 8 - (r.bottom + 4), over = r.top - 4 - 8;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + w > innerWidth - 8 ? r.right - w : r.left)) + 'px';
  if (h <= under || under >= over) { m.style.top = Math.max(8, r.bottom + 4) + 'px'; if (h > under) m.style.maxHeight = Math.max(140, under) + 'px'; }
  else { m.style.top = Math.max(8, r.top - h - 4) + 'px'; if (h > over) m.style.maxHeight = Math.max(140, over) + 'px'; }
  const b = m.getBoundingClientRect(); if (b.bottom > H - 4) m.style.top = Math.max(8, H - 8 - b.height) + 'px';
}
// items: { html, fn, key?, danger?, on? (a tick), sub? (() => items, opens in place) } | { head } | { sep } | { row: html, act: k => … } (buttons data-r that keep the menu open)
let menuShut = null; // the button whose menu a press on it just closed: the click that follows doesn't open it again
function openMenu(anchor, items) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return null; }
  closePops();
  const m = document.createElement('div'); m.className = 'menu'; m.setAttribute('role', 'menu'); if (anchor && anchor.closest && anchor.closest('#side')) m.dataset.side = '1';
  document.body.appendChild(m); const rect = popRect(anchor), trail = []; let idx = -1, btns = [];
  const draw = () => {
    idx = -1;
    m.innerHTML = (trail.length ? '<button role="menuitem" class="mback" data-back="1">' + esc(trail[trail.length - 1].name) + '</button>' : '') + items.map((it, k) => it.head ? '<div class="mh">' + esc(it.head) + '</div>' : it.sep ? '<hr>' : it.row ? '<div class="mrowx" data-k="' + k + '">' + it.row() + '</div>' :
      '<button role="menuitem' + (it.on === undefined ? '' : 'checkbox" aria-checked="' + !!it.on) + '" data-k="' + k + '" class="' + (it.danger ? 'danger' : '') + (it.sub ? ' msub' : '') + (it.on ? ' ticked' : '') + '"' + (it.sub ? ' aria-haspopup="true"' : '') + '>' + it.html + '</button>').join('');
    { const IC = /^\s*((?:\p{Extended_Pictographic}|\p{So}|\p{Sm}|[@＋⧉•?])\uFE0F?)\s+/u, bs = [...m.querySelectorAll('button[data-k]')], hit = bs.filter(b => b.firstChild && b.firstChild.nodeType === 3 && IC.test(b.firstChild.data));
      if (hit.length >= 2) bs.forEach(b => { const t = b.firstChild, g = t && t.nodeType === 3 && t.data.match(IC); if (!g && t && t.nodeType === 1) return; const i = document.createElement('i'); i.className = 'mic'; i.setAttribute('aria-hidden', 'true'); if (g) { i.textContent = g[1]; t.data = t.data.slice(g[0].length); } b.prepend(i); }); }
    btns = [...m.querySelectorAll('button')]; m.scrollTop = 0; placePop(m, rect);
  };
  m.addEventListener('mousedown', e => e.preventDefault());
  const shut = () => { m.remove(); document.removeEventListener('keydown', keys, true); document.removeEventListener('pointerdown', off, true); document.removeEventListener('mousedown', off, true); };
  const into = k => { const it = items[k], name = new DOMParser().parseFromString(it.html.replace(/<small>[\s\S]*?<\/small>/g, ''), 'text/html').body.textContent.trim(); trail.push({ items, name }); items = it.sub(); draw(); };
  const back = () => { const k = trail.pop(); items = k.items; draw(); };
  const pick = (k) => { const it = items[k]; if (it.sub) { into(k); return; } shut(); it.fn(); };
  m.addEventListener('click', e => { if (e.target.closest('[data-back]')) { back(); return; } const rb = e.target.closest('[data-r]'); if (rb) { const h = rb.closest('.mrowx'), it = items[+h.dataset.k]; it.act(rb.dataset.r); if (m.isConnected) { h.innerHTML = it.row(); btns = [...m.querySelectorAll('button')]; } return; } const b = e.target.closest('button[data-k]'); if (b) pick(+b.dataset.k); });
  const keys = (e) => {
    if (!m.isConnected) { shut(); return; }
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { stop(); idx = idx < 0 ? (e.key === 'ArrowDown' ? (trail.length ? 1 : 0) : btns.length - 1) : (idx + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length; btns.forEach((b, i) => b.classList.toggle('on', i === idx)); if (btns[idx]) btns[idx].scrollIntoView({ block: 'nearest' }); }
    else if ((e.key === 'Enter' || (e.key === 'ArrowRight' && btns[idx] && btns[idx].matches('.msub'))) && idx >= 0) { stop(); btns[idx].click(); }
    else if (e.key === 'ArrowLeft' && trail.length) { stop(); back(); }
    else if (e.key === 'Escape') { stop(); if (trail.length) back(); else shut(); } // (only the menu closes, not the block you're typing in)
    else if (e.key === 'Tab') { stop(); shut(); }
    else { const it = items.findIndex(x => x.key && x.key === e.key); if (it >= 0) { stop(); pick(it); } }
  };
  const off = (ev) => { if (!m.isConnected) { shut(); return; } if (!m.contains(ev.target)) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) menuShut = { a: anchor, t: Date.now() }; } };
  draw(); document.addEventListener('keydown', keys, true);
  setTimeout(() => { if (m.isConnected) { document.addEventListener('pointerdown', off, true); document.addEventListener('mousedown', off, true); } }, 0);
  return m;
}
const KEY = isMac ? '⌘' : 'Ctrl+', SHIFT = isMac ? '⇧' : 'Shift+', ALT = isMac ? '⌥' : 'Alt+';
// every kind of block, the six you use most first; typing narrows it down, names that start with what you typed on top
const COMMON = ['p', 'h2', 'math', 'box:def', 'box:thm', 'box:ex'];
function typeList(q) {
  q = (q || '').trim().toLowerCase(); const often = COMMON.concat(['box:proof', 'h1', 'h3', 'box:sol', 'box:prob', 'box:lem']);
  const at = t => { const i = often.indexOf(t[0]); return i < 0 ? 50 + TYPES.indexOf(t) : i; }, starts = t => t[1].toLowerCase().startsWith(q) || t[2].toLowerCase().startsWith(q);
  return TYPES.filter(t => !q || t[1].toLowerCase().includes(q) || t[2].toLowerCase().includes(q) || t[0].includes(q)).sort((x, y) => (q ? starts(y) - starts(x) : 0) || at(x) - at(y));
}
// put a new block after this one; an empty text block becomes the new block instead
function insertType(id, type) {
  const b = state.blocks.get(id); if (state.editing) stopEdit();
  const cur = state.blocks.get(id); if (cur && b.type === 'p' && !(cur.text || '').trim() && !(cur.comments || []).length) { if (type === 'p') startEdit(id); else convertBlocks([id], type); return; }
  insertAfter(id, type);
}
function openInsertMenu(anchor, afterId) {
  if (menuShut && menuShut.a === anchor && Date.now() - menuShut.t < 500) { menuShut = null; return; }
  closePops(); const rect = popRect(anchor), p = document.createElement('div'); p.className = 'pop ins'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Insert');
  p.innerHTML = '<input type="search" placeholder="Search" aria-label="Search kinds of block"><div class="inslist" role="listbox"></div>'; document.body.appendChild(p);
  const inp = p.querySelector('input'), host = p.querySelector('.inslist'); let list = [], idx = 0;
  const more = [['PDF pages', 'to write on', () => { if (state.editing) stopEdit(); pickPrintout(afterId); }], ['LaTeX', 'a .tex file or pasted', () => { if (state.editing) stopEdit(); importTex(afterId); }], ['Interactive demo', 'Claude builds it', () => askWidget(afterId)]];
  const shut = () => { p.remove(); document.removeEventListener('pointerdown', off, true); };
  const draw = () => {
    const q = inp.value.trim().toLowerCase(); idx = 0;
    list = typeList(q).map(t => ({ l: !q && t[0] === 'h2' ? 'Heading' : t[1], m: t[0] === 'p' ? '' : t[2], fn: () => insertType(afterId, t[0]), t: t[0] })).concat(more.filter(x => !q || x[0].toLowerCase().includes(q)).map(x => ({ l: x[0], m: x[1], fn: x[2] })));
    host.innerHTML = list.map((it, k) => (!q && k === COMMON.length ? '<hr>' : '') + '<button role="option" data-k="' + k + '"' + (k === 0 ? ' class="on"' : '') + '>' + esc(it.l) + '<small>' + esc(it.m) + '</small></button>').join('') || '<div class="hint">No match</div>';
  };
  const pick = k => { const it = list[k]; if (!it) return; shut(); it.fn(); };
  const off = ev => { if (!p.isConnected) { shut(); return; } if (!p.contains(ev.target)) { shut(); if (anchor && anchor.nodeType && anchor.contains(ev.target)) menuShut = { a: anchor, t: Date.now() }; } };
  inp.addEventListener('input', draw);
  inp.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = host.querySelectorAll('button'); if (!bs.length) return; idx = (idx + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length; bs.forEach((b, k) => b.classList.toggle('on', k === idx)); bs[idx].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(idx); }
    else if (e.key === 'Escape') { e.preventDefault(); shut(); if (state.editing) startEdit(state.editing); }
  });
  host.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) pick(+b.dataset.k); });
  p.addEventListener('mousedown', e => { if (e.target !== inp) e.preventDefault(); });
  draw(); placePop(p, rect); setTimeout(() => document.addEventListener('pointerdown', off, true), 0);
  if (!COARSE.matches) inp.focus({ preventScroll: true }); // (on a phone the list matters more than the keyboard)
}
// Ask about the selected words, else the selected blocks or the block you're in, else the whole note
// the one way into Ask: about the selected words, else the block you are in, else the whole note (js/ask.js decides which)
function askHere() { SelBub.hide(); Ask.open(); }
function turnItems(ids) {
  const one = ids.length < 2;
  return (one ? [] : [{ html: 'Join into one box', sub: () => ['prob', 'sol', 'proof', 'thm', 'lem', 'claim', 'def', 'ex', 'rmk'].map(k => ({ html: esc(KINDS[k].label), fn: () => combineBlocks(ids, k) })) }, { sep: 1 }])
    .concat(typeList('').filter(t => !['image', 'divider'].concat(one ? [] : ['ink']).includes(t[0])).map(t => ({ html: esc(t[1]) + (t[0] === 'p' ? '' : '<small>' + esc(t[2]) + '</small>'), fn: () => convertBlocks(ids, t[0]) })), ids.some(canBeComment) ? [{ sep: 1 }, { html: ids.length > 1 ? 'Comments in the margin' : 'Comment in the margin', fn: () => blocksToComments(ids) }] : []);
}
function openBlockMenu(id, anchor) {
  const b = state.blocks.get(id); const ids = state.sel.has(id) && state.sel.size > 1 ? selIds() : [id];
  openMenu(anchor, [
    { html: 'Ask<small class="key">' + KEY + 'J</small>', fn: askHere },
    { html: 'Lost here<small>mark it, come back later</small>', fn: () => Ask.lostHere() },
    { html: 'Comment<small class="key">' + KEY + SHIFT + 'M</small>', fn: () => addComment(id, '', '', 'me') },
    { html: 'Mark<small class="key">' + KEY + SHIFT + 'K</small>', sub: () => markItems(ids) }].concat(window.RecallView && window.RecallView.addBlocks ? [{ html: 'Add to Recall', fn: () => window.RecallView.addBlocks(ids) }] : [], [{ sep: 1 },
    { html: 'Turn into', sub: () => turnItems(ids) },
    { html: 'Copy', sub: () => [{ html: ids.length > 1 ? 'Blocks' : 'Block', fn: () => copyBlocks(ids) }, { html: 'LaTeX', fn: () => copyText(ids.map(x => blockLatex(state.blocks.get(x), {})).join('\n\n'), 'LaTeX copied') }].concat(ids.length > 1 ? [] : [{ html: 'A link to this block<small>paste it in your notes</small>', fn: () => copyText('@[' + id + ']', 'Link copied. Paste it in another block.') }]) },
    { html: 'Duplicate<small class="key">' + KEY + 'D</small>', fn: () => duplicateBlocks(ids) },
    { html: 'Move up<small class="key">' + ALT + '↑</small>', fn: () => moveBlocks(ids, -1) }, { html: 'Move down<small class="key">' + ALT + '↓</small>', fn: () => moveBlocks(ids, 1) }, { sep: 1 },
    { html: 'Claude tools', sub: () => claudeItems(id, ids) },
    { html: 'Set aside', sub: () => [b.aside ? { html: 'Merge into the main notes', fn: () => mergeAside(ids) } : { html: 'Make it an aside<small>added after lecture</small>', fn: () => makeAside(ids) }, Extras.menuItem(ids), { html: 'Whiteboard photo as an aside', fn: () => photoAside({ ids, quote: '' }) }] }, { sep: 1 },
    { html: 'Delete<small class="key">⌫</small>', danger: 1, fn: () => deleteBlocks(ids) }]));
}
// what the AI can do with a block (also in its ⋯ menu): ask about it, make something from it, tidy it
function claudeItems(id, ids) {
  const b = state.blocks.get(id); const items = []; const multi = ids && ids.length > 1; const sq = !multi ? selQuoteFor(id) : ''; const t = { bid: id, quote: sq, blocks: multi ? ids : null };
  const ask = mode => () => Ask.ask(t, '', mode);
  items.push({ html: 'Explain', fn: ask('explain') });
  if (!multi && isProofBlock(b)) items.push({ html: 'Check this proof', fn: ask('proof') });
  if (!multi && b && b.type === 'box' && RECALL.has(b.kind)) items.push({ html: 'Quiz me on this', fn: ask('quiz') });
  items.push({ html: 'Make a visual', sub: () => visualItems(multi ? ids : [id], sq) });
  if (multi || isProofBlock(b)) items.push({ html: 'Outline ' + (multi ? 'these blocks' : 'this proof'), fn: () => makeOutline(multi ? ids : [id]) });
  if (!multi && b && (b.type === 'ink' || b.type === 'image')) items.push({ html: 'Type it up<small>text with math, below</small>', fn: () => photoAI(id, 'transcribe') }, { html: 'Redraw as a clean diagram', fn: () => photoAI(id, 'diagram') });
  items.push({ html: 'Clean up<small>keeps a raw copy</small>', fn: () => cleanUp(multi ? ids : [id]) });
  return items;
}
function visualItems(ids, sq) {
  const items = [{ html: 'Still visual<small>like a slide</small>', fn: () => askVisual(ids, false, sq) }, { html: 'Animated<small>built up step by step</small>', fn: () => askVisual(ids, true, sq) }];
  if (ids.length === 1) items.push({ html: 'Interactive<small>sliders, a simulation</small>', fn: () => askWidget(ids[0], true) });
  return items;
}
// what Claude can do with the whole note
function noteToolItems() {
  return [{ html: 'Clean up these notes<small>keeps a copy</small>', fn: () => cleanUp(state.order.slice()) },
    { html: 'Make an outline<small>at the top</small>', fn: () => makeOutline() },
    { html: 'Summarize<small>adds a Summary box</small>', fn: summarizeDoc },
    { html: 'Suggest Recall cards<small>cues and formulas to pick from</small>', fn: () => { setNoteView('recall'); window.RecallView.suggest(); } },
    { html: 'Write a section<small>from your request</small>', fn: () => writeSection() },
    { html: 'Make a visual', sub: () => visualItems([], '') }];
}
function slashMenu(b, f) {
  if (b.type !== 'p') return;
  const m = f.value.match(/^\/(\w*)$/);
  if (!m) { if (state.ac && state.ac.kind === 'slash') closePops(true); return; }
  const q = m[1];
  showAc(f, typeList(q).map(t => ({ label: !q && t[0] === 'h2' ? 'Heading' : t[1], meta: t[0] === 'p' ? '' : t[2], fn: () => { b.text = ''; f.value = ''; if (t[0] === 'p') { refreshPreview(b); return; } convertBlocks([b.id], t[0]); } })), 'slash');
}
function autoComplete(f) {
  const pos = f.selectionStart; const before = f.value.slice(0, pos);
  const m = before.match(/(^|[\s(])@([^\s@\[\]]{0,24})$/);
  if (!m) { if (state.ac && state.ac.kind === 'ref') closePops(true); return; }
  const q = m[2].toLowerCase();
  const cur = f.closest('.blk').dataset.id;
  const ALIAS = { def: 'def defn definition', thm: 'thm theorem', prop: 'prop proposition', lem: 'lem lemma', cor: 'cor corollary', ex: 'ex eg example', pencil: 'exercise try', prob: 'prob problem', sol: 'sol solution', claim: 'claim', proof: 'pf proof', rmk: 'rmk remark', motiv: 'motiv motivation why', ask: 'q question', fix: 'fix correction', sum: 'summary' };
  const key = (b) => b.type === 'math' ? 'eq equation' : (b.type === 'image' || b.type === 'ink') ? 'fig figure' : /^h/.test(b.type) ? 'sec section' : b.type === 'box' ? (ALIAS[b.kind] || '') : '';
  const cands = ordered().filter(b => b.id !== cur && state.nums[b.id] && (b.type !== 'p' || q.length >= 2)).map(b => ({ b, lab: state.nums[b.id].label, t: plain(b.title || b.text || (b.img && b.img.cap) || (b.ink && b.ink.cap) || ''), k: key(b) }))
    .filter(x => !q || (x.lab + ' ' + x.k + ' ' + x.t).toLowerCase().includes(q) || (x.lab + ' ' + x.k).toLowerCase().split(/\s+/).some(w => w.startsWith(q))).reverse().slice(0, 12);
  if (!cands.length) { closePops(true); return; }
  showAc(f, cands.map(x => ({ label: x.t.slice(0, 50) || '—', meta: x.lab, fn: () => { f.setSelectionRange(pos - m[2].length - 1, pos); typeText(f, '@[' + x.b.id + '] '); } })), 'ref');
}
function showAc(f, items, kind) {
  document.querySelectorAll('.pop.ac').forEach(p => p.remove());
  if (!items.length) return;
  const p = document.createElement('div'); p.className = 'pop ac';
  p.innerHTML = items.map((it, k) => '<button data-k="' + k + '"' + (k === 0 ? ' class="on"' : '') + '><span>' + esc(it.label) + '</span><em>' + esc(it.meta) + '</em></button>').join('');
  document.body.appendChild(p);
  // at the caret: a long block's own bottom can be far away. It follows the caret as the page scrolls under it, and closes once that is out of sight
  const place = () => { const r = f.getBoundingClientRect(), c = RT.is(f) && getSelection().rangeCount ? getSelection().getRangeAt(0).getClientRects()[0] : null, at = c ? { left: r.left, right: r.right, top: c.top, bottom: c.bottom } : r;
    if (at.bottom < 44 || at.top > innerHeight) { p.remove(); state.ac = null; } else placePop(p, at); };
  p.addEventListener('mousedown', e => e.preventDefault());
  p.addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (!b) return; p.remove(); state.ac = null; items[+b.dataset.k].fn(); });
  state.ac = { el: p, items, idx: 0, kind, place }; place();
}
function popKey(e) {
  const ac = state.ac; if (!ac || !document.body.contains(ac.el)) return false;
  const btns = ac.el.querySelectorAll('button');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ac.idx = (ac.idx + (e.key === 'ArrowDown' ? 1 : -1) + btns.length) % btns.length; btns.forEach((b, k) => b.classList.toggle('on', k === ac.idx)); btns[ac.idx].scrollIntoView({ block: 'nearest' }); return true; }
  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); const it = ac.items[ac.idx]; closePops(true); it.fn(); return true; }
  if (e.key === 'Escape') { e.preventDefault(); closePops(true); return true; }
  return false;
}

// ---------------------------------------------------------------- symbol palette
// what goes in is what you would type inside a formula, so the palette also teaches the short forms. ‸ = where the caret goes in a template
const PAL = {
  Stats: ['bar(x)', 'hat(theta)', 'sigma^2', 'E[X]', 'Var(X)', 'Cov(X, Y)', 'P(A | B)', 'X ~ ', 'iid', 'N(mu, sigma^2)', 'Bin(n, p)', 'Pois(lambda)', 'Expo(lambda)', 'Unif(0, 1)', 'Beta(a, b)', '"Gamma"(a)', 'chi^2_k', 't_n', 'Phi(z)', 'z_(alpha/2)', '->^d', '->^P', '->^as', 'eqd', 'indep', '1/n sum_(i=1)^n x_i', '(bar(x) - mu)/(sigma/sqrt(n))', 'f_X(x)', 'F_X(x)', 'I(A)', 'binom(n, k) p^k q^(n-k)'],
  Relations: ['<=', '>=', '!=', '~~', '~', 'equiv', 'prop', '->', '=>', '<=>', '|->', '<<', '>>', ':='],
  Operators: ['sum_(i=1)^n ', 'prod_(i=1)^n ', 'int_a^b ', 'lim_(n->oo) ', 'a/b', 'sqrt(x)', 'abs(x)', 'norm(x)', 'binom(n, k)', 'n!', '+-', 'times', 'dot', 'compose', 'x^(-1)', 'x^*', 'floor(x)', 'max_x ', 'argmax_x '],
  Greek: 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Sigma Phi Psi Omega'.split(' '),
  Sets: ['in', 'notin', 'subseteq', 'union', 'inter', 'setminus', 'A^c', 'emptyset', 'forall', 'exists', 'RR', 'NN', 'ZZ', 'QQ', '2^Omega', 'sigma(cal(A))', 'bigunion_n A_n', 'biginter_n A_n', 'cal(F)'],
  Matrices: [['[[a, b], [c, d]]', '[[‸, ], [, ]]'], ['[[a], [b]]', '[[‸], []]'], '\\underset{n \\times p}{X}', 'A^T', 'A^(-1)', 'det(A)', 'tr(A)', 'I_n', 'norm(x)', '\\langle x, y \\rangle', 'x^T A y', 'rank(A)', 'otimes'],
  Calculus: ['partial', 'nabla', 'oo', 'dy/dx', "f'(x)", 'e^x', 'log', 'exp', 'int_0^oo ', 'dx']
};
function openPalette() {
  closePops();
  const p = document.createElement('div'); p.className = 'pop pal';
  const tabs = Object.keys(PAL); let cur = lsGet('nb.palTab') || 'Stats'; if (!PAL[cur]) cur = 'Stats'; let q = '';
  const all = () => Object.values(PAL).flat();
  const shown = it => Array.isArray(it) ? it[0] : it, texOf = it => F.toTex(shown(it)).tex;
  const items = () => q ? all().filter(it => (shown(it) + ' ' + texOf(it)).toLowerCase().includes(q.toLowerCase())).slice(0, 40) : PAL[cur];
  const drawGrid = () => { p.querySelector('.grid').innerHTML = items().map((it, k) => '<button data-k="' + k + '" title="Type: ' + esc(shown(it).trim()) + '"><span class="g">' + km(texOf(it), false) + '</span><span class="w">' + esc(shown(it).trim()) + '</span></button>').join('') || '<span class="hint">No match</span>'; };
  p.innerHTML = '<input class="psearch" placeholder="Search symbols: lam, sum, chi, iid…" aria-label="Search symbols"><div class="ptabs">' + tabs.map(t => '<button data-t="' + t + '" aria-selected="' + (t === cur) + '">' + t + '</button>').join('') + '</div><div class="grid"></div><div class="hint" style="margin-top:6px">Under each symbol: what to type for it between $ and $. LaTeX works too.</div>' +
    '<label class="amath"><input type="checkbox" data-automath' + (autoMathOn() ? ' checked' : '') + '><span>Make formulas as I type<small>x_i or n &gt;= 30 turns into math, and phrases are offered with Tab. Backspace right after puts your words back.</small></span></label>';
  document.body.appendChild(p); drawGrid();
  placePop(p, popRect(null));
  const srch = p.querySelector('.psearch');
  srch.addEventListener('input', () => { q = srch.value.trim(); drawGrid(); });
  srch.addEventListener('keydown', e => { if (e.key === 'Enter') { const b = p.querySelector('.grid button'); if (b) b.click(); } if (e.key === 'Escape') p.remove(); });
  p.addEventListener('mousedown', e => { if (!e.target.closest('.psearch')) e.preventDefault(); });
  p.querySelector('[data-automath]').addEventListener('change', e => { lsSet('nb.automath', e.target.checked ? 'on' : 'off'); RT.tip(null); });
  p.addEventListener('click', e => {
    const t = e.target.closest('[data-t]'); if (t) { cur = t.dataset.t; lsSet('nb.palTab', cur); q = ''; srch.value = ''; p.querySelectorAll('[data-t]').forEach(x => x.setAttribute('aria-selected', x.dataset.t === cur)); drawGrid(); return; }
    const b = e.target.closest('[data-k]'); if (!b) return;
    const fld = state.field && document.body.contains(state.field) ? state.field : null;
    if (!fld) { toast('Click into a block first'); return; }
    const it = items()[+b.dataset.k], ins = Array.isArray(it) ? it[1] : it;
    if (RT.is(fld)) RT.insertMath(fld, ins, /\s$|‸/.test(ins));
    else { const v = fld.value, before = v.slice(0, fld.selectionStart), raw = fld.dataset.eq || fld.closest('.codeb') || (before.match(/(^|[^\\])\$/g) || []).length % 2, t = raw ? (/[A-Za-z0-9)\]]$/.test(before) && /^[A-Za-z]/.test(ins) ? ' ' : '') + ins : '$' + ins.trim() + '$', at = t.indexOf('‸');
      typeText(fld, t.replace('‸', '')); const c = before.length + (at >= 0 ? at : raw ? t.length : t.length - (/\s$/.test(ins) ? 1 : 0)); fld.setSelectionRange(c, c); }
    if (q) p.remove();
  });
  setTimeout(() => document.addEventListener('mousedown', function off(ev) { if (!p.contains(ev.target)) { p.remove(); document.removeEventListener('mousedown', off); } }), 0);
  if (!state.field) srch.focus();
}

// ---------------------------------------------------------------- tables
function tableAction(b, btn) {
  const a = btn.dataset.tb;
  change('edit table', [b.id], () => {
    let rows = rowsOf(b).map(r => r.slice()); const nc = Math.max(...rows.map(r => r.length));
    if (a === 'addrow') rows.push(Array(nc).fill(''));
    if (a === 'addcol') rows = rows.map(r => r.concat(['']));
    const cur = (state.field && state.field.dataset && state.field.dataset.cell || '').split(',').map(Number); const ri = btn.dataset.i != null ? +btn.dataset.i : cur[0], cj = btn.dataset.j != null ? +btn.dataset.j : cur[1];
    if (a === 'delrow' && rows.length > 1 && ri >= 0) rows.splice(ri, 1);
    if (a === 'delcol' && nc > 1 && cj >= 0) rows = rows.map(r => { r.splice(cj, 1); return r; });
    b.rows = rows; delete b.text; Store.saveBlock(state.docId, b, 0);
  });
  const el = $('b-' + b.id); el.querySelector('.slot').innerHTML = ''; renderBlock(b);
  if (a === 'addcol') focusField(b.id, { field: '0,' + (rowsOf(b)[0].length - 1) });
}

// ---------------------------------------------------------------- images
$('fileIn').addEventListener('change', async () => {
  const file = $('fileIn').files[0]; $('fileIn').value = '';
  const id = state.imgTarget; state.imgTarget = null;
  if (!file || !id) return;
  await putImage(id, file, true);
});
// big phone photos are scaled to 2000px and saved as JPEG (≈0.3–0.6 MB instead of 3–5 MB) so storage lasts
async function normalizeImage(file) {
  let bmp = null; try { bmp = await createImageBitmap(file); } catch (e) { return file; }
  const M = Math.max(bmp.width, bmp.height); const big = M > 2000;
  if (!big && (file.type === 'image/png' || file.type === 'image/jpeg') && file.size < 1500000) return file;
  const k = big ? 2000 / M : 1; const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(bmp, 0, 0, c.width, c.height);
  const photo = file.type === 'image/jpeg' || file.type === 'image/heic' || file.size > 1500000;
  return await new Promise(r => c.toBlob(r, photo ? 'image/jpeg' : 'image/png', 0.85));
}
async function storeImage(blob, inline) {
  if (Store.assets && !inline) { const r = await Store.assets.upload(blob, { type: blob.type || 'image/png' }); return { asset: r.id }; }
  const data = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
  return { data };
}
async function putImage(id, file, edit) {
  let b = state.blocks.get(id); if (!b) return;
  const before = snap([id]); const had = !!(b.img && (b.img.asset || b.img.data));
  b.img = Object.assign({ w: 75 }, b.img, { uploading: true }); renderAll();
  try {
    const blob = await normalizeImage(file);
    let stored; try { stored = await storeImage(blob); } catch (e) { if (!Store.assets || !blob || blob.size > 350000) throw e; stored = await storeImage(blob, true); } // upload failed: a small picture is kept inside the note instead
    b = state.blocks.get(id) || b; // (the block may have been refreshed from storage while uploading)
    b.img = Object.assign({}, b.img, stored, { orig: stored.asset || null, origData: stored.data || null, crop: null, uploading: false });
    if (b.img.origData && b.img.origData.length > 1500000) b.img.origData = null;
    Store.saveBlock(state.docId, b, 0); record('add image', before, [id]);
  } catch (e) {
    b = state.blocks.get(id) || b; b.img = Object.assign({}, b.img, { uploading: false });
    const why = e && (e.code === 'not_granted' || e.code === 'permission_denied') ? 'saving pictures isn’t allowed here' : e && (e.code === 'quota_exceeded' || e.code === 'too_large' || e.code === 'invalid_argument') ? 'it’s too large to save' : !navigator.onLine || (e && (e.name === 'TypeError' || e.code === 'unavailable' || e.code === 'network')) ? 'you seem to be offline' : 'something went wrong while saving it';
    toast('Couldn’t add the picture — ' + why + '. Try again in a moment.');
    if (!had && state.blocks.has(id) && !(b.img.asset || b.img.data) && !(b.img.cap || '').trim()) { // don't leave an empty "No image yet" block behind
      if (state.editing === id) { state.editing = null; state.field = null; state.editBefore = null; }
      state.blocks.delete(id); Store.deleteBlock(state.docId, id); state.undo = state.undo.filter(u => !(u.after && id in u.after && u.before && u.before[id] == null && Object.keys(u.after).length === 1));
      sortOrder(); renderAll(); return;
    }
  }
  const el = $('b-' + id); if (el) el.querySelector('.slot').innerHTML = '';
  renderAll();
  if (edit) startEdit(id, { field: 'cap' });
}
document.addEventListener('dragover', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (e.target.closest && e.target.closest('.rpanel')) return;
  const f = e.dataTransfer && [...e.dataTransfer.files].find(x => x.type.startsWith('image/')); if (!f || !state.docId) return;
  e.preventDefault(); const blk = e.target.closest && e.target.closest('.blk');
  const b = insertAfter(blk ? blk.dataset.id : state.order[state.order.length - 1], 'image', { img: { w: 75 } }, false); putImage(b.id, f);
});
function openCrop(id) {
  const b = state.blocks.get(id); if (!b || !b.img) return;
  const src = b.img.orig ? BLOB(b.img.orig) : (b.img.origData || b.img.data);
  const m = document.createElement('div'); m.className = 'modal';
  m.innerHTML = '<div class="mbox"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>Crop image</b><span class="hint">Drag across the part you want to keep.</span></div><div class="cropwrap"><img alt="Image to crop"><div class="cropsel" hidden></div></div><div style="display:flex;gap:6px;margin-top:10px;justify-content:flex-end"><button class="btn" data-x="reset">Use whole image</button><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="apply" disabled>Crop</button></div></div>';
  document.body.appendChild(m);
  const img = m.querySelector('img'), sel = m.querySelector('.cropsel'), wrap = m.querySelector('.cropwrap'); img.src = src;
  let st = null, rect = null;
  const place = () => { if (!rect) return; sel.hidden = false; Object.assign(sel.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' }); m.querySelector('[data-x="apply"]').disabled = rect.w < 6 || rect.h < 6; };
  if (b.img.crop) img.onload = () => { const k = img.clientWidth / img.naturalWidth; const c = b.img.crop; rect = { x: c[0] * k, y: c[1] * k, w: c[2] * k, h: c[3] * k }; place(); };
  const pt = (e) => { const r = img.getBoundingClientRect(); return { x: Math.max(0, Math.min(r.width, e.clientX - r.left)), y: Math.max(0, Math.min(r.height, e.clientY - r.top)) }; };
  wrap.addEventListener('pointerdown', e => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); st = pt(e); rect = { x: st.x, y: st.y, w: 0, h: 0 }; place(); });
  wrap.addEventListener('pointermove', e => { if (!st) return; const p = pt(e); rect = { x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) }; place(); });
  wrap.addEventListener('pointerup', () => { st = null; });
  m.addEventListener('click', async e => {
    const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'cancel') { m.remove(); return; }
    const before = snap([id]);
    if (x.dataset.x === 'reset') { b.img = Object.assign({}, b.img, { asset: b.img.orig || b.img.asset, data: b.img.origData || b.img.data, crop: null }); Store.saveBlock(state.docId, b, 0); record('uncrop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll(); return; }
    x.disabled = true; x.textContent = 'Cropping…';
    try {
      const k = img.naturalWidth / img.clientWidth; const cr = [rect.x * k, rect.y * k, rect.w * k, rect.h * k].map(Math.round);
      const cv = document.createElement('canvas'); cv.width = cr[2]; cv.height = cr[3]; cv.getContext('2d').drawImage(img, cr[0], cr[1], cr[2], cr[3], 0, 0, cr[2], cr[3]);
      const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
      const stored = await storeImage(blob);
      b.img = Object.assign({}, b.img, { asset: stored.asset || null, data: stored.data || null, crop: cr });
      if (!b.img.orig && !b.img.origData) b.img.origData = src.startsWith('data:') ? src : null;
      Store.saveBlock(state.docId, b, 0); record('crop', before, [id]); m.remove(); $('b-' + id).querySelector('.slot').innerHTML = ''; renderAll();
    } catch (err) { x.disabled = false; x.textContent = 'Crop'; toast('Couldn’t crop this image'); }
  });
}

// ---------------------------------------------------------------- shape library (Google-Drawings-like). Each shape: outline + optional detail
// paths, built only from M/L/C/Z so the same path draws in SVG, on canvas, and converts to TikZ.
const KAP = 0.5523;
const fx = (n) => Math.round(n * 10) / 10;
function P(pts, close) { return pts.map((p, i) => (i ? 'L' : 'M') + fx(p[0]) + ' ' + fx(p[1])).join(' ') + (close === false ? '' : ' Z'); }
function ellArc(cx, cy, rx, ry, from, to) { // quarter-arc steps between angles (multiples of 90°), as cubic curves; returns segments without the initial M
  let out = ''; const step = (to > from ? 1 : -1) * Math.PI / 2;
  for (let a = from; Math.abs(a - to) > 1e-6; a += step) {
    const b = a + step; const k = KAP * (step > 0 ? 1 : -1);
    const p0 = [cx + rx * Math.cos(a), cy + ry * Math.sin(a)], p3 = [cx + rx * Math.cos(b), cy + ry * Math.sin(b)];
    const c1 = [p0[0] - k * rx * Math.sin(a), p0[1] + k * ry * Math.cos(a)], c2 = [p3[0] + k * rx * Math.sin(b), p3[1] - k * ry * Math.cos(b)];
    out += ' C' + fx(c1[0]) + ' ' + fx(c1[1]) + ' ' + fx(c2[0]) + ' ' + fx(c2[1]) + ' ' + fx(p3[0]) + ' ' + fx(p3[1]);
  }
  return out;
}
function ellipseD(cx, cy, rx, ry) { return 'M' + fx(cx + rx) + ' ' + fx(cy) + ellArc(cx, cy, rx, ry, 0, 2 * Math.PI) + ' Z'; }
function regPoly(x, y, w, h, n, rot) { const pts = []; for (let i = 0; i < n; i++) { const a = rot + i * 2 * Math.PI / n; pts.push([Math.cos(a), Math.sin(a)]); } const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys); return pts.map(p => [x + (p[0] - x0) / (x1 - x0) * w, y + (p[1] - y0) / (y1 - y0) * h]); }
function roundRectD(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); if (!r) return P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]); return 'M' + fx(x + r) + ' ' + fx(y) + ' L' + fx(x + w - r) + ' ' + fx(y) + ellArc(x + w - r, y + r, r, r, -Math.PI / 2, 0) + ' L' + fx(x + w) + ' ' + fx(y + h - r) + ellArc(x + w - r, y + h - r, r, r, 0, Math.PI / 2) + ' L' + fx(x + r) + ' ' + fx(y + h) + ellArc(x + r, y + h - r, r, r, Math.PI / 2, Math.PI) + ' L' + fx(x) + ' ' + fx(y + r) + ellArc(x + r, y + r, r, r, Math.PI, 1.5 * Math.PI) + ' Z'; }
// [label, category, (x,y,w,h) => [outline, ...details] | {d:[...], open, text:[x,y,w,h] fractions}, default size]
const SHP = {
  rect: ['Rectangle', 'Shapes', (x, y, w, h) => [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])], [180, 80]],
  rrect: ['Rounded rectangle', 'Shapes', (x, y, w, h) => [roundRectD(x, y, w, h, Math.min(w, h) * 0.2)], [180, 80]],
  ellipse: ['Oval', 'Shapes', (x, y, w, h) => [ellipseD(x + w / 2, y + h / 2, Math.abs(w / 2), Math.abs(h / 2))], [150, 90]],
  triangle: ['Triangle', 'Shapes', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h], [x, y + h]])], text: [0.2, 0.4, 0.6, 0.6] }), [140, 120]],
  rtriangle: ['Right triangle', 'Shapes', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y + h], [x, y + h]])], text: [0.05, 0.45, 0.55, 0.55] }), [140, 120]],
  parallelogram: ['Parallelogram', 'Shapes', (x, y, w, h) => { const s = Math.min(w * 0.25, h * 0.6); return [P([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]])]; }, [180, 80]],
  trapezoid: ['Trapezoid', 'Shapes', (x, y, w, h) => { const s = Math.min(w * 0.22, h * 0.6); return [P([[x + s, y], [x + w - s, y], [x + w, y + h], [x, y + h]])]; }, [180, 90]],
  diamond: ['Diamond', 'Shapes', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])], text: [0.2, 0.2, 0.6, 0.6] }), [170, 110]],
  pentagon: ['Pentagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 5, -Math.PI / 2))], [130, 120]],
  hexagon: ['Hexagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 6, 0))], [150, 120]],
  octagon: ['Octagon', 'Shapes', (x, y, w, h) => [P(regPoly(x, y, w, h, 8, Math.PI / 8))], [130, 130]],
  star: ['Star', 'Shapes', (x, y, w, h) => { const o = regPoly(0, 0, 1, 1, 5, -Math.PI / 2); const pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const r = i % 2 ? 0.4 : 1; pts.push([Math.cos(a) * r, Math.sin(a) * r]); } const ys = pts.map(p => p[1]); const y0 = Math.min(...ys), y1 = Math.max(...ys); return { d: [P(pts.map(p => [x + (p[0] + 1) / 2 * w, y + (p[1] - y0) / (y1 - y0) * h]))], text: [0.3, 0.35, 0.4, 0.4] }; }, [130, 125]],
  plus: ['Cross', 'Shapes', (x, y, w, h) => { const a = w * 0.32, b = h * 0.32; return { d: [P([[x + a, y], [x + w - a, y], [x + w - a, y + b], [x + w, y + b], [x + w, y + h - b], [x + w - a, y + h - b], [x + w - a, y + h], [x + a, y + h], [x + a, y + h - b], [x, y + h - b], [x, y + b], [x + a, y + b]])], text: [0.3, 0.3, 0.4, 0.4] }; }, [110, 110]],
  heart: ['Heart', 'Shapes', (x, y, w, h) => ({ d: ['M' + fx(x + w / 2) + ' ' + fx(y + h * 0.28) + ' C' + fx(x + w / 2) + ' ' + fx(y) + ' ' + fx(x) + ' ' + fx(y) + ' ' + fx(x) + ' ' + fx(y + h * 0.32) + ' C' + fx(x) + ' ' + fx(y + h * 0.6) + ' ' + fx(x + w * 0.35) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w / 2) + ' ' + fx(y + h) + ' C' + fx(x + w * 0.65) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w) + ' ' + fx(y + h * 0.6) + ' ' + fx(x + w) + ' ' + fx(y + h * 0.32) + ' C' + fx(x + w) + ' ' + fx(y) + ' ' + fx(x + w / 2) + ' ' + fx(y) + ' ' + fx(x + w / 2) + ' ' + fx(y + h * 0.28) + ' Z'], text: [0.2, 0.25, 0.6, 0.45] }), [120, 110]],
  cloud: ['Cloud', 'Shapes', (x, y, w, h) => { const n = 8, cx = x + w / 2, cy = y + h / 2, rx = w * 0.39, ry = h * 0.32; const pts = []; for (let i = 0; i < n; i++) { const a = -Math.PI / 2 + i * 2 * Math.PI / n; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); } let d = 'M' + fx(pts[0][0]) + ' ' + fx(pts[0][1]); for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % n]; let nx = q[1] - p[1], ny = -(q[0] - p[0]); const mx = (p[0] + q[0]) / 2 - cx, my = (p[1] + q[1]) / 2 - cy; if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; } const L = Math.hypot(nx, ny) || 1; const b = Math.hypot(q[0] - p[0], q[1] - p[1]) * 0.5; d += ' C' + fx(p[0] + nx / L * b) + ' ' + fx(p[1] + ny / L * b) + ' ' + fx(q[0] + nx / L * b) + ' ' + fx(q[1] + ny / L * b) + ' ' + fx(q[0]) + ' ' + fx(q[1]); } return { d: [d + ' Z'], text: [0.18, 0.25, 0.64, 0.5] }; }, [180, 120]],
  cylinder: ['Cylinder', '3D', (x, y, w, h) => { const ry = Math.min(h * 0.14, w * 0.25), cx = x + w / 2, rx = w / 2; return { d: ['M' + fx(x) + ' ' + fx(y + ry) + ellArc(cx, y + ry, rx, ry, Math.PI, 2 * Math.PI) + ' L' + fx(x + w) + ' ' + fx(y + h - ry) + ellArc(cx, y + h - ry, rx, ry, 0, Math.PI) + ' Z', 'M' + fx(x) + ' ' + fx(y + ry) + ellArc(cx, y + ry, rx, ry, Math.PI, 0)], text: [0.05, 2 * ry / h + 0.02, 0.9, 1 - 2 * ry / h - 0.06] }; }, [120, 140]],
  cube: ['Cuboid', '3D', (x, y, w, h) => { const d = Math.min(w, h) * 0.24; return { d: [P([[x, y + d], [x + d, y], [x + w, y], [x + w, y + h - d], [x + w - d, y + h], [x, y + h]]), P([[x, y + d], [x + w - d, y + d], [x + w, y]], false), P([[x + w - d, y + d], [x + w - d, y + h]], false)], text: [0, d / h, 1 - d / w, 1 - d / h] }; }, [150, 130]],
  cone: ['Cone', '3D', (x, y, w, h) => { const ry = Math.min(h * 0.12, w * 0.22), cx = x + w / 2; return { d: ['M' + fx(cx) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y + h - ry) + ellArc(cx, y + h - ry, w / 2, ry, 0, Math.PI) + ' Z'], text: [0.2, 0.4, 0.6, 0.45] }; }, [120, 140]],
  sphere: ['Sphere', '3D', (x, y, w, h) => ({ d: [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), 'M' + fx(x) + ' ' + fx(y + h / 2) + ellArc(x + w / 2, y + h / 2, w / 2, h * 0.14, Math.PI, 0)] }), [120, 120]],
  process: ['Process', 'Flowchart', (x, y, w, h) => [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]])], [180, 80]],
  decision: ['Decision', 'Flowchart', (x, y, w, h) => ({ d: [P([[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]])], text: [0.2, 0.2, 0.6, 0.6] }), [170, 110]],
  terminator: ['Terminator (start / end)', 'Flowchart', (x, y, w, h) => [roundRectD(x, y, w, h, h / 2)], [180, 70]],
  data: ['Data (input / output)', 'Flowchart', (x, y, w, h) => { const s = Math.min(w * 0.2, h * 0.5); return [P([[x + s, y], [x + w, y], [x + w - s, y + h], [x, y + h]])]; }, [180, 80]],
  predefined: ['Predefined process', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), P([[x + w * 0.1, y], [x + w * 0.1, y + h]], false), P([[x + w * 0.9, y], [x + w * 0.9, y + h]], false)], text: [0.12, 0, 0.76, 1] }), [180, 80]],
  document: ['Document', 'Flowchart', (x, y, w, h) => ({ d: ['M' + fx(x) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y) + ' L' + fx(x + w) + ' ' + fx(y + h * 0.82) + ' C' + fx(x + w * 0.75) + ' ' + fx(y + h * 0.66) + ' ' + fx(x + w * 0.55) + ' ' + fx(y + h * 0.75) + ' ' + fx(x + w / 2) + ' ' + fx(y + h * 0.85) + ' C' + fx(x + w * 0.4) + ' ' + fx(y + h * 1.02) + ' ' + fx(x + w * 0.2) + ' ' + fx(y + h * 1.04) + ' ' + fx(x) + ' ' + fx(y + h * 0.9) + ' Z'], text: [0, 0, 1, 0.8] }), [170, 100]],
  manual: ['Manual input', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y + h * 0.28], [x + w, y], [x + w, y + h], [x, y + h]])], text: [0, 0.25, 1, 0.75] }), [170, 90]],
  delay: ['Delay', 'Flowchart', (x, y, w, h) => { const r = Math.min(h / 2, w / 2); return ['M' + fx(x) + ' ' + fx(y) + ' L' + fx(x + w - r) + ' ' + fx(y) + ellArc(x + w - r, y + h / 2, r, h / 2, -Math.PI / 2, Math.PI / 2) + ' L' + fx(x) + ' ' + fx(y + h) + ' Z']; }, [160, 80]],
  database: ['Database', 'Flowchart', (x, y, w, h) => SHP.cylinder[2](x, y, w, h), [120, 130]],
  offpage: ['Off-page connector', 'Flowchart', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h * 0.65], [x + w / 2, y + h], [x, y + h * 0.65]])], text: [0, 0, 1, 0.65] }), [100, 100]],
  preparation: ['Preparation', 'Flowchart', (x, y, w, h) => { const s = Math.min(w * 0.18, h * 0.5); return [P([[x + s, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x + s, y + h], [x, y + h / 2]])]; }, [180, 80]],
  connector: ['Connector', 'Flowchart', (x, y, w, h) => [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2)], [60, 60]],
  rarrow: ['Right arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.4, h * 0.8); return { d: [P([[x, y + t], [x + w - hd, y + t], [x + w - hd, y], [x + w, y + h / 2], [x + w - hd, y + h], [x + w - hd, y + h - t], [x, y + h - t]])], text: [0, 0.3, 0.75, 0.4] }; }, [170, 80]],
  larrow: ['Left arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.4, h * 0.8); return { d: [P([[x + w, y + t], [x + hd, y + t], [x + hd, y], [x, y + h / 2], [x + hd, y + h], [x + hd, y + h - t], [x + w, y + h - t]])], text: [0.25, 0.3, 0.75, 0.4] }; }, [170, 80]],
  uarrow: ['Up arrow', 'Block arrows', (x, y, w, h) => { const t = w * 0.3, hd = Math.min(h * 0.4, w * 0.8); return [P([[x + t, y + h], [x + t, y + hd], [x, y + hd], [x + w / 2, y], [x + w, y + hd], [x + w - t, y + hd], [x + w - t, y + h]])]; }, [80, 160]],
  darrow: ['Down arrow', 'Block arrows', (x, y, w, h) => { const t = w * 0.3, hd = Math.min(h * 0.4, w * 0.8); return [P([[x + t, y], [x + t, y + h - hd], [x, y + h - hd], [x + w / 2, y + h], [x + w, y + h - hd], [x + w - t, y + h - hd], [x + w - t, y]])]; }, [80, 160]],
  lrarrow: ['Left-right arrow', 'Block arrows', (x, y, w, h) => { const t = h * 0.3, hd = Math.min(w * 0.25, h * 0.8); return { d: [P([[x, y + h / 2], [x + hd, y], [x + hd, y + t], [x + w - hd, y + t], [x + w - hd, y], [x + w, y + h / 2], [x + w - hd, y + h], [x + w - hd, y + h - t], [x + hd, y + h - t], [x + hd, y + h]])], text: [0.2, 0.3, 0.6, 0.4] }; }, [190, 80]],
  chevron: ['Chevron', 'Block arrows', (x, y, w, h) => { const s = Math.min(w * 0.3, h * 0.5); return { d: [P([[x, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x, y + h], [x + s, y + h / 2]])], text: [0.2, 0, 0.6, 1] }; }, [160, 80]],
  homeplate: ['Pentagon arrow', 'Block arrows', (x, y, w, h) => { const s = Math.min(w * 0.3, h * 0.5); return { d: [P([[x, y], [x + w - s, y], [x + w, y + h / 2], [x + w - s, y + h], [x, y + h]])], text: [0, 0, 0.8, 1] }; }, [170, 80]],
  callout: ['Callout', 'Callouts', (x, y, w, h) => { const b = y + h * 0.75; return { d: [P([[x, y], [x + w, y], [x + w, b], [x + w * 0.42, b], [x + w * 0.2, y + h], [x + w * 0.25, b], [x, b]])], text: [0, 0, 1, 0.75] }; }, [190, 110]],
  bubble: ['Speech bubble', 'Callouts', (x, y, w, h) => { const b = h * 0.78; const cx = x + w / 2, cy = y + b / 2; return { d: [ellipseD(cx, cy, w / 2, b / 2), P([[x + w * 0.28, y + b * 0.9], [x + w * 0.15, y + h], [x + w * 0.42, y + b * 0.97]], false)], text: [0.12, 0.08, 0.76, 0.62] }; }, [190, 120]],
  lbrace: ['Left brace {', 'Brackets', (x, y, w, h) => ({ d: ['M' + fx(x + w) + ' ' + fx(y) + ' C' + fx(x + w * 0.4) + ' ' + fx(y) + ' ' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.45) + ' ' + fx(x) + ' ' + fx(y + h / 2) + ' C' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.55) + ' ' + fx(x + w * 0.4) + ' ' + fx(y + h) + ' ' + fx(x + w) + ' ' + fx(y + h)], open: true }), [40, 160]],
  rbrace: ['Right brace }', 'Brackets', (x, y, w, h) => ({ d: ['M' + fx(x) + ' ' + fx(y) + ' C' + fx(x + w * 0.6) + ' ' + fx(y) + ' ' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.45) + ' ' + fx(x + w) + ' ' + fx(y + h / 2) + ' C' + fx(x + w * 0.5) + ' ' + fx(y + h * 0.55) + ' ' + fx(x + w * 0.6) + ' ' + fx(y + h) + ' ' + fx(x) + ' ' + fx(y + h)], open: true }), [40, 160]],
  lbracket: ['Left bracket [', 'Brackets', (x, y, w, h) => ({ d: [P([[x + w, y], [x, y], [x, y + h], [x + w, y + h]], false)], open: true }), [30, 160]],
  rbracket: ['Right bracket ]', 'Brackets', (x, y, w, h) => ({ d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], false)], open: true }), [30, 160]],
  frame: ['Frame', 'Shapes', (x, y, w, h) => { const t = Math.min(w, h) * 0.12; return { d: [P([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]), P([[x + t, y + t], [x + w - t, y + t], [x + w - t, y + h - t], [x + t, y + h - t]])], text: [0.12, 0.12, 0.76, 0.76] }; }, [150, 110]],
  donut: ['Ring', 'Shapes', (x, y, w, h) => ({ d: [ellipseD(x + w / 2, y + h / 2, w / 2, h / 2), ellipseD(x + w / 2, y + h / 2, w * 0.3, h * 0.3)], text: [0.25, 0.25, 0.5, 0.5] }), [120, 120]],
  eqplus: ['Plus', 'Equation', (x, y, w, h) => { const a = w * 0.4, b = h * 0.4; return { d: [P([[x + a, y], [x + w - a, y], [x + w - a, y + b], [x + w, y + b], [x + w, y + h - b], [x + w - a, y + h - b], [x + w - a, y + h], [x + a, y + h], [x + a, y + h - b], [x, y + h - b], [x, y + b], [x + a, y + b]])], notext: true }; }, [70, 70]],
  eqminus: ['Minus', 'Equation', (x, y, w, h) => ({ d: [P([[x, y + h * 0.4], [x + w, y + h * 0.4], [x + w, y + h * 0.6], [x, y + h * 0.6]])], notext: true }), [70, 70]],
  eqtimes: ['Multiply', 'Equation', (x, y, w, h) => { const t = 0.14; const pts = [[0, t], [t, 0], [0.5, 0.5 - t], [1 - t, 0], [1, t], [0.5 + t, 0.5], [1, 1 - t], [1 - t, 1], [0.5, 0.5 + t], [t, 1], [0, 1 - t], [0.5 - t, 0.5]]; return { d: [P(pts.map(p => [x + p[0] * w, y + p[1] * h]))], notext: true }; }, [70, 70]],
  eqequal: ['Equal', 'Equation', (x, y, w, h) => ({ d: [P([[x, y + h * 0.25], [x + w, y + h * 0.25], [x + w, y + h * 0.42], [x, y + h * 0.42]]) + ' ' + P([[x, y + h * 0.58], [x + w, y + h * 0.58], [x + w, y + h * 0.75], [x, y + h * 0.75]])], notext: true }), [70, 70]]
};
const SHP_CATS = ['Shapes', '3D', 'Flowchart', 'Block arrows', 'Callouts', 'Brackets', 'Equation'];
function shpGeo(s) { const def = SHP[s.t]; if (!def) return null; let r = def[2](s.x, s.y, s.w, s.h); if (Array.isArray(r)) r = { d: r }; return r; }
function shpIcon(kind, size) { const def = SHP[kind]; const n = size || 20; let r = def[2](2, 3, n - 4, n - 6); if (Array.isArray(r)) r = { d: r }; return '<svg viewBox="0 0 ' + n + ' ' + n + '" width="' + n + '" height="' + n + '" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" aria-hidden="true">' + r.d.map(d => '<path d="' + d + '"/>').join('') + '</svg>'; }
// SVG path (M/L/C/Z only) → TikZ path
function pathTikz(d, n) {
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || []; let i = 0, out = '', first = true; const num = () => +tok[i++];
  while (i < tok.length) {
    const c = tok[i++].toUpperCase();
    if (c === 'M') { out += (first ? '' : ' ') + '(' + n(num()) + ',' + n(num()) + ')'; first = false; }
    else if (c === 'L') out += ' -- (' + n(num()) + ',' + n(num()) + ')';
    else if (c === 'C') { const a = [num(), num()], b = [num(), num()], e = [num(), num()]; out += ' .. controls (' + n(a[0]) + ',' + n(a[1]) + ') and (' + n(b[0]) + ',' + n(b[1]) + ') .. (' + n(e[0]) + ',' + n(e[1]) + ')'; }
    else if (c === 'Z') out += ' -- cycle';
  }
  return out;
}

// ---------------------------------------------------------------- drawing engine: handwriting + shapes / arrows / text boxes, used by
// drawing blocks in typed notes and by the pages of handwritten notes
const INK_COLORS = ['#1B2430', '#7A828C', '#2F5D8A', '#B3261E', '#2E7D32', '#7A3E9D', '#B86E00'];
const HL_COLORS = ['#FFE45C', '#9BF07A', '#FF9BD2', '#8FD3FF', '#FFB35C'];
const HL_W = { 1.6: 10, 2.4: 18, 3.6: 28 };
const inPoly = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 2; i < P.length; j = i, i += 2) { const xi = P[i], yi = P[i + 1], xj = P[j], yj = P[j + 1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi || 1e-9) + xi) c = !c; } return c; };
const ZB = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_'; const ZI = {}; for (let i = 0; i < 64; i++) ZI[ZB[i]] = i;
// stroke points [x,y,pressure,...] stored compactly: zig-zag deltas in a base-32 varint alphabet (≈1.3 chars per number)
function zenc(a) { let s = ''; const pv = [0, 0, 0]; for (let i = 0; i < a.length; i++) { const c = i % 3; const v = Math.round(a[i]); const d = v - pv[c]; pv[c] = v; let z = d >= 0 ? 2 * d : -2 * d - 1; do { const lo = z % 32; z = Math.floor(z / 32); s += ZB[lo + (z > 0 ? 32 : 0)]; } while (z > 0); } return s; }
function zdec(s) { const out = []; const pv = [0, 0, 0]; let z = 0, mul = 1; for (let i = 0; i < s.length; i++) { const v = ZI[s[i]]; if (v === undefined) continue; z += (v & 31) * mul; if (v & 32) { mul *= 32; continue; } const d = z % 2 ? -(z + 1) / 2 : z / 2; const c = out.length % 3; pv[c] += d; out.push(pv[c]); z = 0; mul = 1; } return out; }
// drawings that live outside the notes (the scratch panel) register here by id
function inkB(id) { return (Ink.ext && Ink.ext[id]) || state.blocks.get(id); }
function sPts(s) { if (s.p) return s.p; if (!s._p) { const a = s.z ? zdec(s.z) : []; const q = s.q || 1; s._p = q === 1 ? a : a.map((v, i) => i % 3 === 2 ? v : v / q); } return s._p; }
function setPts(s, a) { const q = s.q || 1; s.z = zenc(q === 1 ? a : a.map((v, i) => i % 3 === 2 ? v : v * q)); delete s.p; s._p = q === 1 ? a.map((v, i) => i % 3 === 2 ? v : Math.round(v)) : a.map((v, i) => i % 3 === 2 ? Math.round(v) : Math.round(v * q) / q); delete s._bb; }
// light smoothing of a finished stroke: removes hand / digitiser jitter, keeps the ends
function smoothPts(p) { const n = p.length / 3; if (n < 4) return p; let a = p.slice(); for (let pass = 0; pass < 2; pass++) { const b = a.slice(); for (let i = 1; i < n - 1; i++) for (let c = 0; c < 3; c++) b[i * 3 + c] = (a[(i - 1) * 3 + c] + 2 * a[i * 3 + c] + a[(i + 1) * 3 + c]) / 4; a = b; } return a; }
const SZN = new WeakMap();
// the area shown can be larger than the drawing's own size (the scratch whiteboard fills the window): _vw/_vh, never saved
const VW = (ink) => ink._vw || ink.w || 1000, VH = (ink) => ink._vh || ink.h || 420;
const HAS_P2D = typeof Path2D === 'function';
const BOXY = new Set(Object.keys(SHP).concat(['text', 'tbl']));
const LINEY = new Set(['line', 'arrow']);
const LINE_TOOLS = { line: ['Line', 'line'], arrow: ['Arrow', 'arrow'], dbl: ['Double arrow', 'arrow'], curve: ['Curved arrow', 'arrow'], elbow: ['Elbow connector', 'arrow'] };
const SHAPE_TOOLS = new Set(Object.keys(SHP).concat(Object.keys(LINE_TOOLS), ['tbl']));
const isPutTool = t => t === 'tbl' || !!LINE_TOOLS[t] || (!!SHP[t] && t !== 'text'), putIcon = t => t === 'tbl' ? Ink.IC.tbl : LINE_TOOLS[t] ? Ink.lineIcon(t) : shpIcon(SHP[t] ? t : 'rect', 18);
const INK_TOUCH = (navigator.maxTouchPoints || 0) > 0 || !!(window.matchMedia && matchMedia('(any-pointer: coarse)').matches); // a touch screen: show the "draw with finger" switch
const INK_KEYS = { s: 'lasso', v: 'select', p: 'pen', h: 'hl', e: 'erase', r: 'rect', o: 'ellipse', d: 'diamond', a: 'arrow', l: 'line', c: 'curve', t: 'text' };
const LBL_CACHE = new Map();
function lblHtml(t) { let h = LBL_CACHE.get(t); if (h === undefined) { h = textHtml(t); if (LBL_CACHE.size > 400) LBL_CACHE.clear(); LBL_CACHE.set(t, h); } return h; }
const hexRgb = (c) => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = m ? parseInt(m[1], 16) : 0x1B2430; return [n >> 16, (n >> 8) & 255, n & 255]; };
const tint = (c, a) => { const [r, g, b] = hexRgb(c); return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')'; };

const Ink = {
  ext: {},
  tool: lsGet('nb.inkTool') || 'pen', color: lsGet('nb.inkColor') || '#1B2430', size: +(lsGet('nb.inkSize') || 2.4), penOnly: lsGet('nb.penOnly') !== '0', penSeen: lsGet('nb.penSeen') === '1', penDown: false, penUpAt: -1e9, snapPages: lsGet('nb.inkSnap') === '1', lastInk: lsGet('nb.inkTool') === 'hl' ? 'hl' : 'pen', hlColor: lsGet('nb.hlColor') || HL_COLORS[0], clip: null, fill: lsGet('nb.inkFill') === '1',
  ctl: {}, active: null,
  data(b) { if (!b.ink) b.ink = { w: 1000, h: 420, bg: 'plain', strokes: [], shapes: [] }; b.ink.strokes = b.ink.strokes || []; b.ink.shapes = b.ink.shapes || []; return b.ink; },
  has(ink) { return !!(ink && (ink.img || (ink.strokes && ink.strokes.length) || (ink.shapes && ink.shapes.length))); }, // a PDF printout counts as content even with no ink on it
  setTool(t) { Ink.tool = t; if (t === 'pen' || t === 'hl') Ink.lastInk = t; lsSet('nb.inkTool', t); Ink.syncBars(); for (const c of Object.values(Ink.ctl)) if (c.box && document.body.contains(c.box)) c.box.dataset.tool = t; },
  sw() { return Ink.size < 2 ? 2 : Ink.size < 3 ? 3 : 4.5; },
  // palm rejection (like OneNote / GoodNotes): while the pen is on the screen, hovering over it or just lifted, a touch is the hand resting on it — never ink, pan or zoom
  palm(e) { if (!e || e.pointerType !== 'touch') return false; const dt = performance.now() - Ink.penUpAt; return (Ink.penDown && dt < 10000) || dt < 300; },
  notePen() { if (!Ink.penSeen) { Ink.penSeen = true; lsSet('nb.penSeen', '1'); } },
  newShape(t, x, y) {
    let extra = null; if (LINE_TOOLS[t]) { extra = t === 'curve' ? { style: 'curve', bend: 0 } : t === 'elbow' ? { style: 'elbow' } : t === 'dbl' ? { both: 1 } : null; t = LINE_TOOLS[t][1]; }
    const s = Object.assign({ id: uid('s'), t, c: Ink.color, sw: Ink.sw() }, extra || {});
    if (BOXY.has(t)) Object.assign(s, { x, y, w: 0, h: 0 }); else Object.assign(s, { x1: x, y1: y, x2: x, y2: y });
    if (Ink.fill && t !== 'text' && BOXY.has(t) && !(shpGeo(Object.assign({ x: 0, y: 0, w: 10, h: 10 }, s)) || {}).open) s.fill = 1;
    if (t === 'text') { s.w = 280; s.h = 0; }
    if (t === 'tbl') { s.rows = 3; s.cols = 3; s.cells = [['', '', ''], ['', '', ''], ['', '', '']]; delete s.fill; }
    return s;
  },
  // ---- tables inside drawings
  cellRect(s, i, j) { const cw = s.w / (s.cols || 1), ch = s.h / (s.rows || 1); return { x: s.x + j * cw, y: s.y + i * ch, w: cw, h: ch }; },
  cellAt(s, x, y) { const i = Math.max(0, Math.min((s.rows || 1) - 1, Math.floor((y - s.y) / (s.h / (s.rows || 1))))); const j = Math.max(0, Math.min((s.cols || 1) - 1, Math.floor((x - s.x) / (s.w / (s.cols || 1))))); return [i, j]; },
  // selected cells of a table in a drawing (Nov 11, user): click a cell of a selected table, drag or Shift-click for several
  cellSel(ctl) { const c = ctl && ctl.cs; if (!c || ctl.label || ctl.sel.size !== 1 || !ctl.sel.has(c.s) || c.s.t !== 'tbl') return null; Ink.tblFix(c.s);
    const cl = (v, n) => Math.max(0, Math.min(n - 1, v)); c.a = [cl(c.a[0], c.s.rows), cl(c.a[1], c.s.cols)]; c.b = [cl(c.b[0], c.s.rows), cl(c.b[1], c.s.cols)];
    return Object.assign(c, { r0: Math.min(c.a[0], c.b[0]), r1: Math.max(c.a[0], c.b[0]), c0: Math.min(c.a[1], c.b[1]), c1: Math.max(c.a[1], c.b[1]) }); },
  cellsTsv(c) { const out = []; for (let i = c.r0; i <= c.r1; i++) { const r = []; for (let j = c.c0; j <= c.c1; j++) r.push(String(c.s.cells[i][j] || '').replace(/[\t\n]/g, ' ')); out.push(r.join('\t')); } return out.join('\n'); },
  inTblInside(s, q, k) { const e = 7 / (k || 1); return q[0] > s.x + e && q[0] < s.x + s.w - e && q[1] > s.y + e && q[1] < s.y + s.h - e; },
  aimCell(s, q) { if (s && s.t === 'tbl' && q) s._cell = Ink.cellAt(s, q[0], q[1]); return s; },
  tblFix(s) { s.rows = Math.max(1, s.rows || 1); s.cols = Math.max(1, s.cols || 1); s.cells = s.cells || []; for (let i = 0; i < s.rows; i++) { s.cells[i] = s.cells[i] || []; for (let j = 0; j < s.cols; j++) if (s.cells[i][j] == null) s.cells[i][j] = ''; s.cells[i].length = s.cols; } s.cells.length = s.rows; },
  // ---- geometry
  shapeMap(ink) { const m = {}; for (const s of ink.shapes || []) m[s.id] = s; return m; },
  boxOf(s) { return { x: s.x, y: s.y, w: s.w, h: s.t === 'text' ? (s.h || s._h || 34) : s.h }; },
  center(s) { const b = Ink.boxOf(s); return [b.x + b.w / 2, b.y + b.h / 2]; },
  boundary(s, toward) {
    const b = Ink.boxOf(s); const c = [b.x + b.w / 2, b.y + b.h / 2]; const hw = Math.max(1, b.w / 2), hh = Math.max(1, b.h / 2);
    const dx = toward[0] - c[0], dy = toward[1] - c[1]; const L = Math.hypot(dx, dy); if (L < 1) return c;
    let t;
    if (s.t === 'ellipse') t = 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2);
    else if (s.t === 'diamond') t = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
    else t = Math.min(hw / Math.max(1e-6, Math.abs(dx)), hh / Math.max(1e-6, Math.abs(dy)));
    t = Math.min(t, 1) + 5 / L;
    return [c[0] + dx * t, c[1] + dy * t];
  },
  // where an attached arrow end aims: the spot it was attached at (f = [u, v] of the shape's box), else the centre
  anchorPt(s, f) { const b = Ink.boxOf(s); if (!f) return [b.x + b.w / 2, b.y + b.h / 2]; return [b.x + f[0] * b.w, b.y + f[1] * b.h]; },
  // where an attached end is drawn: exactly the spot it was attached at; arrows attached before v201 stop at the outline, aimed at the centre
  exitPt(s, f, toward) { return f ? Ink.anchorPt(s, f) : Ink.boundary(s, toward); },
  // attach end 1 or 2 of a line to a shape at the point (x, y): it stays exactly there and moves with the shape
  bindEnd(s, which, sh, x, y) {
    s['a' + which] = sh.id; const b = Ink.boxOf(sh); const u = (x - b.x) / Math.max(1, b.w), v = (y - b.y) / Math.max(1, b.h);
    s['f' + which] = [+u.toFixed(4), +v.toFixed(4)]; return s;
  },
  ends(s, map) { const g = Ink.lineGeo(s, map); return [g.a, g.b]; },
  // geometry of a line / arrow: straight, curved (one bend through a handle) or elbow (right angles)
  lineGeo(s, map) {
    const A = s.a1 && map[s.a1], Bs = s.a2 && map[s.a2];
    const f1 = A ? s.f1 : null, f2 = Bs ? s.f2 : null;
    const r1 = A ? Ink.anchorPt(A, f1) : [s.x1, s.y1], r2 = Bs ? Ink.anchorPt(Bs, f2) : [s.x2, s.y2];
    if (s.style === 'curve') {
      const dx = r2[0] - r1[0], dy = r2[1] - r1[1]; const L = Math.hypot(dx, dy) || 1; const nx = -dy / L, ny = dx / L; const bend = s.bend || 0;
      const m = [(r1[0] + r2[0]) / 2, (r1[1] + r2[1]) / 2]; const q = [m[0] + nx * 2 * bend, m[1] + ny * 2 * bend];
      const a = A ? Ink.exitPt(A, f1, q) : r1, b = Bs ? Ink.exitPt(Bs, f2, q) : r2;
      const c1 = [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1])], c2 = [b[0] + 2 / 3 * (q[0] - b[0]), b[1] + 2 / 3 * (q[1] - b[1])];
      const pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, u = 1 - t; pts.push([u * u * a[0] + 2 * u * t * q[0] + t * t * b[0], u * u * a[1] + 2 * u * t * q[1] + t * t * b[1]]); }
      return { a, b, pts, d: 'M' + fx(a[0]) + ' ' + fx(a[1]) + ' C' + fx(c1[0]) + ' ' + fx(c1[1]) + ' ' + fx(c2[0]) + ' ' + fx(c2[1]) + ' ' + fx(b[0]) + ' ' + fx(b[1]), mid: pts[12], endFrom: q, startFrom: q, n: [nx, ny], m };
    }
    if (s.style === 'elbow') {
      const horiz = Math.abs(r2[0] - r1[0]) >= Math.abs(r2[1] - r1[1]); let a, b, pts;
      if (horiz) { const sx = Math.sign(r2[0] - r1[0]) || 1; a = A ? Ink.exitPt(A, f1, [r1[0] + sx * 1e4, r1[1]]) : r1; b = Bs ? Ink.exitPt(Bs, f2, [r2[0] - sx * 1e4, r2[1]]) : r2; const mx = (a[0] + b[0]) / 2; pts = [a, [mx, a[1]], [mx, b[1]], b]; }
      else { const sy = Math.sign(r2[1] - r1[1]) || 1; a = A ? Ink.exitPt(A, f1, [r1[0], r1[1] + sy * 1e4]) : r1; b = Bs ? Ink.exitPt(Bs, f2, [r2[0], r2[1] - sy * 1e4]) : r2; const my = (a[1] + b[1]) / 2; pts = [a, [a[0], my], [b[0], my], b]; }
      const ef = Math.hypot(pts[2][0] - b[0], pts[2][1] - b[1]) > 1 ? pts[2] : a, sf = Math.hypot(pts[1][0] - a[0], pts[1][1] - a[1]) > 1 ? pts[1] : b;
      return { a, b, pts, d: P(pts, false), mid: [(pts[1][0] + pts[2][0]) / 2, (pts[1][1] + pts[2][1]) / 2], endFrom: ef, startFrom: sf };
    }
    let a = r1, b = r2; if (A) a = Ink.exitPt(A, f1, r2); if (Bs) b = Ink.exitPt(Bs, f2, r1);
    return { a, b, pts: [a, b], d: P([a, b], false), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], endFrom: a, startFrom: b };
  },
  textRect(s) {
    if (s.t === 'text') return Ink.boxOf(s);
    const g = shpGeo(s); const fr = (g && g.text) || [0, 0, 1, 1]; const pad = 6;
    return { x: s.x + fr[0] * s.w + pad, y: s.y + fr[1] * s.h, w: Math.max(10, fr[2] * s.w - 2 * pad), h: Math.max(10, fr[3] * s.h) };
  },
  bboxOf(it, ink) {
    if (it.t === 'pen' || it.t === 'hl' || !it.t || it.z || it.p) {
      if (!it.id || it.z || it.p) {
        if (it._bb) return it._bb;
        const p = sPts(it); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
        const r = (it.w || 2) / 2; return (it._bb = { x: x0 - r, y: y0 - r, w: x1 - x0 + 2 * r, h: y1 - y0 + 2 * r });
      }
    }
    if (BOXY.has(it.t)) return Ink.boxOf(it);
    const g = Ink.lineGeo(it, Ink.shapeMap(ink)); const xs = g.pts.map(p => p[0]), ys = g.pts.map(p => p[1]); const x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
  },
  segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1]; const L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); },
  hitShape(s, x, y, tol, map) {
    if (BOXY.has(s.t)) { const b = Ink.boxOf(s); return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol; }
    const g = Ink.lineGeo(s, map); for (let i = 1; i < g.pts.length; i++) if (Ink.segDist([x, y], g.pts[i - 1], g.pts[i]) < tol + (s.sw || 3)) return true; return false;
  },
  hitStroke(s, x, y, tol) { const p = sPts(s); const r = tol + (s.w || 2) / 2; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i] - x) < r && Math.abs(p[i + 1] - y) < r && Math.hypot(p[i] - x, p[i + 1] - y) < r) return true; for (let i = 3; i < p.length; i += 3) if (Ink.segDist([x, y], [p[i - 3], p[i - 2]], [p[i], p[i + 1]]) < r) return true; return false; },
  hit(ink, x, y, tol, shapesOnly) {
    const map = Ink.shapeMap(ink); const sh = ink.shapes || [];
    for (let i = sh.length - 1; i >= 0; i--) if (LINEY.has(sh[i].t) && Ink.hitShape(sh[i], x, y, tol, map)) return { s: sh[i] };
    for (let i = sh.length - 1; i >= 0; i--) if (BOXY.has(sh[i].t) && Ink.hitShape(sh[i], x, y, tol, map)) return { s: sh[i] };
    if (shapesOnly) return null;
    const st = ink.strokes || [];
    for (let i = st.length - 1; i >= 0; i--) if (Ink.hitStroke(st[i], x, y, tol)) return { st: st[i] };
    return null;
  },
  // ---- painting
  // printouts: a page image under the ink
  _img: {},
  imgFor(id) {
    if (!id) return null; let e = Ink._img[id]; if (e) return e;
    e = Ink._img[id] = { img: new Image(), ok: false, p: null };
    e.p = new Promise(res => { e.img.onload = () => { e.ok = true; res(e); Ink.onImgLoaded(id); }; e.img.onerror = () => res(e); });
    e.img.src = BLOB(id); return e;
  },
  onImgLoaded(id) {
    document.querySelectorAll('.blk').forEach(el => { const b = state.blocks.get(el.dataset.id); if (!b || !b.ink || b.ink.img !== id) return; const box = el.querySelector('.drawbox'); const c = Ink.ctl[b.id]; if (c && c.box === box) c.repaint(); else if (box) Ink.paint(box, Ink.data(b)); });
  },
  bg(ctx, ink, W, H, k, edit) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    if (ink.img) { const e = Ink.imgFor(ink.img); if (e.ok) ctx.drawImage(e.img, 0, 0, W, Math.min(H, (ink.ih || ink.h || 1) * W / (ink.w || 1000))); return; } // extra space added below stays blank
    const bg = ink.bg || 'plain';
    if (bg === 'plain') return; // blank means blank
    ctx.strokeStyle = bg === 'grid' ? 'rgba(47,93,138,.13)' : 'rgba(47,93,138,.17)'; ctx.lineWidth = 1;
    const step = (ink.w === 850 ? 34 : 32) * k; ctx.beginPath();
    for (let y = step * (ink.w === 850 ? 2.5 : 1); y < H; y += step) { ctx.moveTo(0, Math.round(y) + .5); ctx.lineTo(W, Math.round(y) + .5); }
    if (bg === 'grid') for (let x = step; x < W; x += step) { ctx.moveTo(Math.round(x) + .5, 0); ctx.lineTo(Math.round(x) + .5, H); }
    ctx.stroke();
    if (bg === 'lines' && ink.w === 850) { ctx.strokeStyle = 'rgba(179,38,30,.22)'; ctx.beginPath(); ctx.moveTo(Math.round(70 * k) + .5, 0); ctx.lineTo(Math.round(70 * k) + .5, H); ctx.stroke(); }
  },
  stroke(ctx, s, k, pts, partial) {
    const p = pts || sPts(s); if (!p || p.length < 3) return;
    ctx.save();
    if (s.t === 'hl') { ctx.globalAlpha = HL_COLORS.includes(s.c) ? 0.55 : 0.32; ctx.globalCompositeOperation = 'multiply'; }
    ctx.strokeStyle = s.c; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (p.length === 3) { ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(p[0] * k, p[1] * k, Math.max(0.6, s.w * k * (0.5 + p[2] / 100) / 2), 0, Math.PI * 2); ctx.fill(); ctx.restore(); return; }
    const n = p.length / 3; const X = (i) => p[i * 3] * k, Y = (i) => p[i * 3 + 1] * k; const MX = (i) => (p[i * 3] + p[i * 3 + 3]) / 2 * k, MY = (i) => (p[i * 3 + 1] + p[i * 3 + 4]) / 2 * k;
    if (s.t === 'hl') { ctx.lineWidth = s.w * k; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); if (n === 2) ctx.lineTo(X(1), Y(1)); else { ctx.lineTo(MX(0), MY(0)); for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), MX(i), MY(i)); ctx.lineTo(X(n - 1), Y(n - 1)); } ctx.stroke(); ctx.restore(); return; }
    const W = (i) => Math.max(0.6, s.w * k * (0.45 + (p[i * 3 + 2] / 100) * 1.1));
    if (!partial && !pts && HAS_P2D) { // whole stroke: geometry built once (in page units) and reused at every zoom
      if (s._pp !== p || s._pw !== s.w) { s._path = Ink.runs(s, p); s._pp = p; s._pw = s.w; }
      ctx.scale(k, k); for (const r of s._path) { ctx.lineWidth = Math.max(0.6 / k, r[0]); ctx.stroke(r[1]); } ctx.restore(); return;
    }
    if (!partial) { // whole stroke: one path per run of (nearly) equal width — a few draw calls instead of one per segment
      const qw = (w) => Math.round(w * 4) / 4; let cw = qw(W(0)); ctx.lineWidth = cw; ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(MX(0), MY(0));
      for (let i = 1; i <= n - 2; i++) { const w = qw(W(i)); if (w !== cw) { ctx.stroke(); cw = w; ctx.lineWidth = w; ctx.beginPath(); ctx.moveTo(MX(i - 1), MY(i - 1)); } ctx.quadraticCurveTo(X(i), Y(i), MX(i), MY(i)); }
      const wl = qw(W(n - 1)); if (wl !== cw) { ctx.stroke(); ctx.lineWidth = wl; ctx.beginPath(); ctx.moveTo(MX(n - 2), MY(n - 2)); } ctx.lineTo(X(n - 1), Y(n - 1)); ctx.stroke(); ctx.restore(); return;
    }
    // live drawing passes only the newest 3 points: draw just the newest piece
    const from = partial ? Math.max(1, n - 2) : 1, to = partial ? n - 2 : n - 2;
    if (!partial || n === 2) { ctx.lineWidth = W(0); ctx.beginPath(); ctx.moveTo(X(0), Y(0)); ctx.lineTo(MX(0), MY(0)); ctx.stroke(); }
    for (let i = from; i <= to; i++) { ctx.lineWidth = W(i); ctx.beginPath(); ctx.moveTo(MX(i - 1), MY(i - 1)); ctx.quadraticCurveTo(X(i), Y(i), MX(i), MY(i)); ctx.stroke(); }
    if (!partial && n >= 2) { ctx.lineWidth = W(n - 1); ctx.beginPath(); ctx.moveTo(MX(n - 2), MY(n - 2)); ctx.lineTo(X(n - 1), Y(n - 1)); ctx.stroke(); }
    ctx.restore();
  },
  // a pen stroke as a few Path2D runs of (nearly) equal width, in page units
  runs(s, p) {
    const n = p.length / 3, out = []; const X = (i) => p[i * 3], Y = (i) => p[i * 3 + 1], MX = (i) => (p[i * 3] + p[i * 3 + 3]) / 2, MY = (i) => (p[i * 3 + 1] + p[i * 3 + 4]) / 2;
    const W = (i) => Math.round(s.w * (0.45 + (p[i * 3 + 2] / 100) * 1.1) * 8) / 8;
    let cw = W(0), path = new Path2D(); path.moveTo(X(0), Y(0)); path.lineTo(MX(0), MY(0));
    for (let i = 1; i <= n - 2; i++) { const w = W(i); if (w !== cw) { out.push([cw, path]); cw = w; path = new Path2D(); path.moveTo(MX(i - 1), MY(i - 1)); } path.quadraticCurveTo(X(i), Y(i), MX(i), MY(i)); }
    const wl = W(n - 1); if (wl !== cw) { out.push([cw, path]); cw = wl; path = new Path2D(); path.moveTo(MX(n - 2), MY(n - 2)); } path.lineTo(X(n - 1), Y(n - 1)); out.push([cw, path]);
    return out;
  },
  headPath(a, b, sw) { const ang = Math.atan2(b[1] - a[1], b[0] - a[0]); const L = 10 + sw * 2.4, W = 0.42; const p1 = [b[0] - L * Math.cos(ang - W), b[1] - L * Math.sin(ang - W)], p2 = [b[0] - L * Math.cos(ang + W), b[1] - L * Math.sin(ang + W)]; return [p1, b, p2]; },
  svgShape(s, map, o) {
    const sw = s.sw || 3; const c = s.c || '#1B2430'; const fill = s.fill ? tint(c, 0.12) : 'none'; const f = (n) => Math.round(n * 10) / 10;
    let g = '';
    if (s.t === 'tbl') {
      Ink.tblFix(s); const fs = (s.fs || 20);
      g += '<rect x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="' + f(s.h) + '" fill="' + (s.fill ? fill : '#ffffff') + '" fill-opacity="' + (s.fill ? 1 : 0.001) + '" stroke="' + c + '" stroke-width="' + sw + '"/>';
      if (s.head) { const r0 = Ink.cellRect(s, 0, 0); g += '<rect x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="' + f(r0.h) + '" fill="' + tint(c, 0.12) + '" stroke="none"/>'; }
      for (let i = 1; i < s.rows; i++) { const y = s.y + i * s.h / s.rows; g += '<line x1="' + f(s.x) + '" y1="' + f(y) + '" x2="' + f(s.x + s.w) + '" y2="' + f(y) + '" stroke="' + c + '" stroke-width="' + Math.max(1, sw * 0.6) + '"/>'; }
      for (let j = 1; j < s.cols; j++) { const x = s.x + j * s.w / s.cols; g += '<line x1="' + f(x) + '" y1="' + f(s.y) + '" x2="' + f(x) + '" y2="' + f(s.y + s.h) + '" stroke="' + c + '" stroke-width="' + Math.max(1, sw * 0.6) + '"/>'; }
      for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) {
        const t = s.cells[i][j]; if (!t || (s._editing && s._cell && s._cell[0] === i && s._cell[1] === j)) continue; const r = Ink.cellRect(s, i, j);
        g += '<foreignObject x="' + f(r.x + 4) + '" y="' + f(r.y + 2) + '" width="' + f(r.w - 8) + '" height="' + f(r.h - 4) + '" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-b" style="width:' + f(r.w - 8) + 'px;height:' + f(r.h - 4) + 'px;font-size:' + fs + 'px;color:#1B2430' + (s.head && i === 0 ? ';font-weight:600' : '') + '">' + lblHtml(t) + '</div></foreignObject>';
      }
      return g;
    }
    const geo = SHP[s.t] ? shpGeo(s) : null;
    if (geo) {
      const hole = s.t === 'frame' || s.t === 'donut';
      if (hole) g = '<path d="' + geo.d.join(' ') + '" fill-rule="evenodd" fill="' + fill + '" stroke="' + c + '" stroke-width="' + sw + '" stroke-linejoin="round"/>';
      else geo.d.forEach((d, i) => { g += '<path d="' + d + '" fill="' + (i === 0 && !geo.open ? fill : 'none') + '" stroke="' + c + '" stroke-width="' + sw + '" stroke-linejoin="round" stroke-linecap="round"/>'; });
    } else if (LINEY.has(s.t)) {
      const L = Ink.lineGeo(s, map); const hp = (from, to) => '<polyline points="' + Ink.headPath(from, to, sw).map(p => f(p[0]) + ',' + f(p[1])).join(' ') + '" fill="none" stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"/>';
      g = '<path d="' + L.d + '" fill="none" stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"' + (s.dash ? ' stroke-dasharray="' + sw * 3 + ' ' + sw * 2.5 + '"' : '') + '/>';
      if (s.t === 'arrow') { g += hp(L.endFrom, L.b); if (s.both) g += hp(L.startFrom, L.a); }
    }
    if (s.txt && !s._editing) {
      const fs = s.fs || 22; const col = s.t === 'text' ? c : '#1B2430';
      if (s.t === 'text') g += '<foreignObject x="' + f(s.x) + '" y="' + f(s.y) + '" width="' + f(s.w) + '" height="2000" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-t" data-sid="' + s.id + '" style="width:' + f(s.w) + 'px;font-size:' + fs + 'px;color:' + col + '">' + lblHtml(s.txt) + '</div></foreignObject>';
      else if (BOXY.has(s.t)) { const r = Ink.textRect(s); g += '<foreignObject x="' + f(r.x) + '" y="' + f(r.y) + '" width="' + f(r.w) + '" height="' + f(r.h) + '" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-b" style="width:' + f(r.w) + 'px;height:' + f(r.h) + 'px;font-size:' + fs + 'px;color:' + col + '">' + lblHtml(s.txt) + '</div></foreignObject>'; }
      else { const L = Ink.lineGeo(s, map); const mx = L.mid[0], my = L.mid[1]; g += '<foreignObject x="' + f(mx - 160) + '" y="' + f(my - 100) + '" width="320" height="200" style="overflow:visible"><div xmlns="http://www.w3.org/1999/xhtml" class="dl dl-a" style="font-size:' + (fs * 0.9) + 'px;color:' + c + '"><span>' + lblHtml(s.txt) + '</span></div></foreignObject>'; }
    }
    return g;
  },
  svgInner(ink, o) {
    const map = Ink.shapeMap(ink); let h = '';
    for (const s of ink.shapes || []) h += Ink.svgShape(s, map, o);
    const ctl = o && o.ctl;
    if (ctl && ctl.temp) h += '<g opacity=".85">' + Ink.svgShape(ctl.temp, map, o) + '</g>';
    if (ctl) {
      const k = ctl.box._k || 1; const hs = 5 / k;
      const gb = Ink.groupBox(ctl, ink);
      if (gb) { h += '<rect x="' + gb.x + '" y="' + gb.y + '" width="' + gb.w + '" height="' + gb.h + '" fill="rgba(47,93,138,.04)" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" stroke-dasharray="' + (5 / k) + ' ' + (3 / k) + '"/>'; for (const p of Ink.groupHandles(gb)) h += '<rect x="' + (p[0] - hs) + '" y="' + (p[1] - hs) + '" width="' + 2 * hs + '" height="' + 2 * hs + '" rx="' + (1.5 / k) + '" fill="#fff" stroke="#2F5D8A" stroke-width="' + (1.4 / k) + '"/>'; }
      if (ctl.lasso && ctl.lasso.length > 3) h += '<polyline points="' + ctl.lasso.map(v => v.toFixed(1)).join(' ') + '" fill="rgba(47,93,138,.06)" stroke="#2F5D8A" stroke-width="' + (1.3 / k) + '" stroke-dasharray="' + (4 / k) + ' ' + (3 / k) + '"/>';
      if (!gb) for (const it of ctl.sel) { const b = Ink.bboxOf(it, ink); h += '<rect x="' + (b.x - 4 / k) + '" y="' + (b.y - 4 / k) + '" width="' + (b.w + 8 / k) + '" height="' + (b.h + 8 / k) + '" fill="none" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" stroke-dasharray="' + (4 / k) + ' ' + (3 / k) + '"/>'; }
      if (ctl.sel.size === 1) { const one = [...ctl.sel][0]; Ink.handles(one, ink).forEach((p, i) => { h += LINEY.has(one.t) && i === 2 ? '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + hs * 1.1 + '" fill="#2F5D8A" stroke="#fff" stroke-width="' + (1.4 / k) + '"><title>Drag to curve the line</title></circle>' : '<rect x="' + (p[0] - hs) + '" y="' + (p[1] - hs) + '" width="' + 2 * hs + '" height="' + 2 * hs + '" rx="' + (1.5 / k) + '" fill="#fff" stroke="#2F5D8A" stroke-width="' + (1.4 / k) + '"/>'; }); }
      { const cs = Ink.cellSel(ctl); if (cs) { const a = Ink.cellRect(cs.s, cs.r0, cs.c0), z = Ink.cellRect(cs.s, cs.r1, cs.c1), an = Ink.cellRect(cs.s, cs.a[0], cs.a[1]);
        h += '<rect class="tcsel" x="' + a.x + '" y="' + a.y + '" width="' + (z.x + z.w - a.x) + '" height="' + (z.y + z.h - a.y) + '" fill="rgba(47,93,138,.14)" stroke="#2F5D8A" stroke-width="' + (2 / k) + '" pointer-events="none"/>';
        h += '<rect x="' + (an.x + 1.5 / k) + '" y="' + (an.y + 1.5 / k) + '" width="' + (an.w - 3 / k) + '" height="' + (an.h - 3 / k) + '" fill="none" stroke="#2F5D8A" stroke-width="' + (1.2 / k) + '" pointer-events="none"/>'; } }
      if (ctl.marquee) { const m = ctl.marquee; h += '<rect x="' + Math.min(m[0], m[2]) + '" y="' + Math.min(m[1], m[3]) + '" width="' + Math.abs(m[2] - m[0]) + '" height="' + Math.abs(m[3] - m[1]) + '" fill="rgba(47,93,138,.07)" stroke="#2F5D8A" stroke-width="' + (1 / k) + '"/>'; }
    }
    return h;
  },
  // a selection of several things, or of handwriting, gets one box with corner handles (scale) — like OneNote
  groupBox(ctl, ink) {
    const items = [...ctl.sel]; if (!items.length || ctl.label) return null; if (items.length === 1 && items[0].id) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const it of items) { const b = Ink.bboxOf(it, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const pd = 6 / (ctl.box._k || 1); return { x: x0 - pd, y: y0 - pd, w: x1 - x0 + 2 * pd, h: y1 - y0 + 2 * pd };
  },
  // pages far off-screen give their canvas memory back (lets you zoom in on long notebooks)
  watchVis(box) {
    if (!('IntersectionObserver' in window)) return;
    if (!Ink._vio) Ink._vio = new IntersectionObserver(es => { for (const e of es) { const bx = e.target; bx._vis = e.isIntersecting; if (!bx._vis && !bx._stale && !(Ink.active && Ink.active.box === bx)) { const cv = bx.querySelector('canvas'); const b = inkB(bx.dataset.ink); if (cv && cv.width > 1 && b) Ink.paint(bx, Ink.data(b)); continue; } /* perf: a page far off screen gives its canvas memory back */ if (bx._vis && bx._stale) { bx._stale = false; const id = bx.dataset.ink; const b = inkB(id); if (!b) continue; const c = Ink.ctl[id]; if (c && c.box === bx) c.repaint(); else Ink.paint(bx, Ink.data(b)); } } }, { root: typeof inkScroller === 'function' ? inkScroller() : document.getElementById('scroll'), rootMargin: '1600px 1600px' });
    if (!box._watched) { box._watched = true; Ink._vio.observe(box); }
  },
  groupHandles(g) { return [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]]; },
  copySel(ctl, cut) {
    const b = inkB(ctl.id); if (!b || !ctl.sel.size) return; const ink = Ink.data(b); const map = Ink.shapeMap(ink);
    const items = [...ctl.sel].map(it => { const c = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); if (c.id && LINEY.has(c.t)) { const [a, e] = Ink.ends(it, map); c.x1 = a[0]; c.y1 = a[1]; c.x2 = e[0]; c.y2 = e[1]; } return c; });
    Ink.clip = { items, from: ctl.id, n: 0 }; Ink.syncBars();
    if (cut) Ink.delSel(ctl); toast((cut ? 'Cut ' : 'Copied ') + items.length + (items.length === 1 ? ' item' : ' items') + ' — ⌘V or Paste to put ' + (items.length === 1 ? 'it' : 'them') + ' on any page');
  },
  paste(ctl) {
    const C0 = Ink.clip; const b = ctl && inkB(ctl.id); if (!C0 || !b) return; const ink = Ink.data(b); const before = snap([ctl.id]);
    const off = C0.from === ctl.id ? 24 * (++C0.n) : 0; const idmap = {}; const out = [];
    for (const it of C0.items) { const c = JSON.parse(JSON.stringify(it)); if (c.id) idmap[c.id] = c.id = uid('s'); out.push(c); }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const tmp = { strokes: [], shapes: [] };
    for (const c of out) { if (c.id) { if (LINEY.has(c.t)) { c.a1 = idmap[c.a1]; c.a2 = idmap[c.a2]; if (!c.a1) { delete c.a1; delete c.f1; } if (!c.a2) { delete c.a2; delete c.f2; } } } }
    for (const c of out) { const bb = Ink.bboxOf(c, tmp); x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); }
    const W = ink.w || 1000, H = ink.h || 420; let dx = off, dy = off; if (x1 + dx > W) dx = Math.max(-x0, W - x1); if (y1 + dy > H) dy = Math.max(-y0, H - y1);
    for (const c of out) { if (c.id) { if (BOXY.has(c.t)) { c.x += dx; c.y += dy; } else { c.x1 += dx; c.y1 += dy; c.x2 += dx; c.y2 += dy; } ink.shapes.push(c); } else { setPts(c, sPts(c).map((v, i) => i % 3 === 2 ? v : i % 3 === 0 ? v + dx : v + dy)); ink.strokes.push(c); } }
    if (!['select', 'lasso'].includes(Ink.tool)) Ink.setTool('lasso');
    ctl.sel = new Set(out); Ink.active = ctl; ctl.repaint(); ctl.save('paste', before); Ink.syncBars();
  },
  handles(it, ink) {
    if (!it.t || it.t === 'pen' || it.t === 'hl') return [];
    if (BOXY.has(it.t)) { const b = Ink.boxOf(it); return it.t === 'text' ? [[b.x + b.w, b.y + b.h / 2]] : [[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]; }
    const g = Ink.lineGeo(it, Ink.shapeMap(ink)); const sg = (it.bend || 0) < 0 ? -1 : 1, d = it.style === 'elbow' ? 0 : 16;
    // the bend handle sits just off the line, so grabbing the arrow itself moves it instead of bending it
    let n = g.n; if (!n) { const dx = g.b[0] - g.a[0], dy = g.b[1] - g.a[1], L = Math.hypot(dx, dy) || 1; n = [-dy / L, dx / L]; }
    return [g.a, g.b, [g.mid[0] + n[0] * d * sg, g.mid[1] + n[1] * d * sg]];
  },
  sSig(st) { const z = st.z || ''; const p = st.p || st._p; let h = z ? z.length * 7 + z.charCodeAt(0) * 3 + z.charCodeAt(1) * 5 + z.charCodeAt(2) * 11 + z.charCodeAt(3) * 13 + z.charCodeAt(4) * 17 + z.charCodeAt(5) * 19 : (p ? p.length * 7 + p[0] * 3 + p[1] * 5 : 0); h += (st.w || 0) * 97; for (const c of String(st.c || '') + (st.t || '')) h = (h * 31 + c.charCodeAt(0)) | 0; return h | 0; },
  // add one finished stroke to the cached layer without redrawing everything
  cacheAppend(box, ink, st) { const c = box._cache; if (!c || !c.base) return; const k = box._k || 1; const dpr = c.dpr || 1; const c2 = c.cv.getContext('2d'); c2.setTransform(dpr, 0, 0, dpr, -(c.ox || 0) * dpr, -(c.oy || 0) * dpr); Ink.stroke(c2, st, k); c.sig = (c.sig * 31 + Ink.sSig(st)) | 0; c.n++; c.key = c.base.concat([c.sig, c.n, c.tail || '']).join('/'); },
  // low-latency 2D context (Chrome/Edge draw it straight to the screen; other browsers ignore the hint)
  ctx(cv) { if (!cv._c) { let c = null; try { c = cv.getContext('2d', { desynchronized: true }); } catch (e) {} cv._c = c || cv.getContext('2d'); } return cv._c; },
  runJob(box, all) {
    const j = box._job; if (!j) return; clearTimeout(j.t); const S = j.ink.strokes || []; const t0 = performance.now();
    while (j.i < S.length) { const st = S[j.i++]; if (!j.inReg || j.inReg(st)) Ink.stroke(j.c2, st, j.k); if (!all && (j.i & 7) === 0 && performance.now() - t0 > 6) break; }
    if (j.i < S.length) { j.t = setTimeout(() => Ink.runJob(box), 0); return; }
    let sig = 0; for (const st of S) sig = (sig * 31 + Ink.sSig(st)) | 0;
    const c = j.cache; c.sig = sig; c.n = S.length; c.key = c.base.concat([sig, c.n, c.tail]).join('/'); if (box._cache && box._cache !== c) box._cache.cv.width = 0; box._cache = c; box._job = null; if (j.reg) box._reg = j.reg; // free the old bitmap at once (iPad Safari caps canvas memory)
    if (!all) { const ctl = Object.values(Ink.ctl).find(x => x && x.box === box); if (ctl) ctl.repaint(); else Ink.paint(box, j.ink, j.o); }
  },
  cancelJob(box) { const j = box && box._job; if (j) { clearTimeout(j.t); j.cache.cv.width = 0; box._job = null; } },
  // pen down while a redraw is still running: finish it right now so the new ink lands on the right picture
  finishJob(box) { if (box && box._job) { Ink.runJob(box, true); const ctl = Object.values(Ink.ctl).find(x => x && x.box === box); if (ctl) ctl.repaint(); } },
  // while zooming: stretch the existing picture (instant), redraw it sharp once the zooming pauses
  quickScale(ctl, cssW) {
    const box = ctl && ctl.box; if (!box || !box.isConnected) return; const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b);
    cssW = cssW || box.clientWidth; const k = cssW / VW(ink), h = VH(ink) * k; box.style.height = h + 'px';
    const cv = box.querySelector('canvas'); const r0 = box._reg; if (cv) { if (r0) { const f = cssW / r0.cssW; Object.assign(cv.style, { left: r0.ox * f + 'px', top: r0.oy * f + 'px', width: r0.rw * f + 'px', height: r0.rh * f + 'px' }); } else { cv.style.width = cssW + 'px'; cv.style.height = h + 'px'; } }
    clearTimeout(ctl._qz); ctl._qz = setTimeout(() => { ctl._qz = 0; ctl.repaint(); }, 170);
  },
  flushScale(ctl) { if (ctl && ctl._qz) { clearTimeout(ctl._qz); ctl._qz = 0; ctl.repaint(); } },
  // redraw only the area around changed strokes in the cached layer (erasing / undo stay fast on full pages)
  cacheDirty(box, ink, dirty, delta) {
    const c = box && box._cache; if (!c || !c.base || !dirty.length) return false;
    const S = ink.strokes || []; if (c.n !== S.length - (delta || 0)) { box._cache.key = ''; return false; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const s of dirty) { const bb = Ink.bboxOf(s, ink); x0 = Math.min(x0, bb.x); y0 = Math.min(y0, bb.y); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); }
    x0 -= 3; y0 -= 3; x1 += 3; y1 += 3;
    const k = box._k || 1, cssW = c.cssW || box.clientWidth || 700, dpr = c.dpr || 1; const c2 = c.cv.getContext('2d');
    c2.save(); c2.setTransform(dpr, 0, 0, dpr, -(c.ox || 0) * dpr, -(c.oy || 0) * dpr); c2.beginPath(); c2.rect(x0 * k, y0 * k, (x1 - x0) * k, (y1 - y0) * k); c2.clip();
    Ink.bg(c2, ink, cssW, VH(ink) * k, k, c.base[4]);
    for (const st of S) { const bb = st._bb || Ink.bboxOf(st, ink); if (bb.x > x1 || bb.y > y1 || bb.x + bb.w < x0 || bb.y + bb.h < y0) continue; Ink.stroke(c2, st, k); }
    c2.restore();
    let sig = 0; for (const st of S) sig = (sig * 31 + Ink.sSig(st)) | 0; c.sig = sig; c.n = S.length; c.key = c.base.concat([sig, c.n, c.tail || '']).join('/');
    return true;
  },
  scroller(box) { return box.closest('.scrpad') || (box.closest('.blk-page') && $('blocks')) || $('scroll'); },
  // which part of the board to draw: everything for normal sizes; for a big board the visible area plus ¾ of a screen around it
  region(box, cssW, cssH) {
    const all = { ox: 0, oy: 0, rw: cssW, rh: cssH, cssW, cssH };
    if (cssW * cssH < 1.6e6) return all;
    const prev = box._reg; if (box.style.transform && prev && prev.cssW === cssW) return prev;
    const sc = Ink.scroller(box); const r = box.getBoundingClientRect(), v = sc.getBoundingClientRect();
    const vx0 = Math.max(0, Math.max(v.left, 0) - r.left), vy0 = Math.max(0, Math.max(v.top, 0) - r.top), vx1 = Math.min(cssW, Math.min(v.right, innerWidth) - r.left), vy1 = Math.min(cssH, Math.min(v.bottom, innerHeight) - r.top);
    if (vx1 <= vx0 || vy1 <= vy0) return prev && prev.cssW === cssW && prev.cssH === cssH ? prev : all;
    if (prev && prev.cssW === cssW && prev.cssH === cssH && vx0 >= prev.ox && vy0 >= prev.oy && vx1 <= prev.ox + prev.rw && vy1 <= prev.oy + prev.rh) return prev; // still covered: keep it
    const mx = (vx1 - vx0) * 0.4 + 40, my = (vy1 - vy0) * 0.4 + 40;
    const ox = Math.max(0, Math.floor(vx0 - mx)), oy = Math.max(0, Math.floor(vy0 - my)); const x1 = Math.min(cssW, Math.ceil(vx1 + mx)), y1 = Math.min(cssH, Math.ceil(vy1 + my));
    return { ox, oy, rw: x1 - ox, rh: y1 - oy, cssW, cssH };
  },
  // scrolling a big board past the drawn area: draw the newly visible part
  onScroll() {
    for (const c of Object.values(Ink.ctl)) { const box = c && c.box; const r = box && box._reg; if (!r || !box.isConnected || (r.rw >= r.cssW && r.rh >= r.cssH)) continue;
      const nr = Ink.region(box, r.cssW, r.cssH); if (nr !== r) c.repaint(); }
  },
  paint(box, ink, o) {
    if (!box) return; if (box.tagName === 'CANVAS') box = box.closest('.drawbox') || box.parentElement;
    if (!box.isConnected) { requestAnimationFrame(() => { if (box.isConnected) Ink.paint(box, ink, o); }); return; }
    o = o || {}; ink = ink || {};
    const W0 = VW(ink), H0 = VH(ink);
    const cssW = box.clientWidth || (box.parentElement && box.parentElement.clientWidth) || 700;
    const k = cssW / W0, cssH = H0 * k; let dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    box.style.height = cssH + 'px'; box._k = k;
    const cv = box.querySelector('canvas');
    if (cv && (box._vis === false || (box._vis === undefined && inkFarOff(box)))) { Ink.cancelJob(box); Object.assign(cv.style, { left: '0px', top: '0px', width: cssW + 'px', height: cssH + 'px' }); if (cv.width > 1) { cv.width = 1; cv.height = 1; } if (box._cache) box._cache.cv.width = 0; box._cache = null; box._reg = null; box._stale = true; }
    else if (cv) {
      // a big board (zoomed scratch paper, zoomed page) only draws the part you can see plus a margin, so redraws and zoom stay fast
      const reg = Ink.region(box, cssW, cssH); const { ox, oy, rw, rh } = reg;
      if (rw * dpr > 3000) dpr = Math.max(1, 3000 / rw); if (rw * rh * dpr * dpr > 4.5e6) dpr = Math.max(rw * rh > 4.5e6 ? 0.7 : 1, Math.sqrt(4.5e6 / (rw * rh)));
      const pw = Math.round(rw * dpr), ph = Math.round(rh * dpr);
      // strokes are drawn once into a cached layer; repaints just copy it (fast with thousands of strokes)
      const hide = o.hide && o.hide.size ? o.hide : null; const strokes = ink.strokes || [];
      let sig = 0, n = 0; for (const st of strokes) { if (hide && hide.has(st)) continue; sig = (sig * 31 + Ink.sSig(st)) | 0; n++; }
      const tail = ink.img ? ink.img + (Ink.imgFor(ink.img).ok ? '+' : '-') : '';
      const base = [pw, ph, k.toFixed(5), ink.bg || 'plain', !!o.ctl, ox, oy]; const key = base.concat([sig, n, tail]).join('/');
      const inReg = (st) => { const bb = st._bb || Ink.bboxOf(st, ink); return !(bb.x * k > ox + rw || bb.y * k > oy + rh || (bb.x + bb.w) * k < ox || (bb.y + bb.h) * k < oy); };
      let cache = box._cache, ready = true;
      if (!cache || cache.key !== key) {
        const job = box._job;
        if (job && job.key === key) ready = false; // still being drawn in the background: keep showing the old picture
        else {
          Ink.cancelJob(box);
          const fresh = { cv: document.createElement('canvas'), base, tail, dpr, ox, oy, cssW, cssH }; fresh.cv.width = pw; fresh.cv.height = ph; const c2 = fresh.cv.getContext('2d'); c2.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
          Ink.bg(c2, ink, cssW, cssH, k, !!o.ctl);
          // a big page is redrawn in small slices between frames, so the pen / scrolling never wait for it
          if (strokes.length > 350 && !hide && !(o.ctl && o.ctl.sel.size) && !o.now) { box._job = { key, cache: fresh, c2, i: 0, ink, k, o, inReg, reg }; Ink.runJob(box); if (box._job) ready = false; else cache = box._cache; }
          else { for (const st of strokes) if (!(hide && hide.has(st)) && inReg(st)) Ink.stroke(c2, st, k); fresh.key = key; fresh.sig = sig; fresh.n = n; if (box._cache) box._cache.cv.width = 0; cache = box._cache = fresh; box._reg = reg; }
        }
      }
      if (!ready) { const r0 = box._reg; if (r0 && r0.cssW !== cssW) { const f = cssW / r0.cssW; Object.assign(cv.style, { left: r0.ox * f + 'px', top: r0.oy * f + 'px', width: r0.rw * f + 'px', height: r0.rh * f + 'px' }); } }
      if (ready) {
        Object.assign(cv.style, { left: ox + 'px', top: oy + 'px', width: rw + 'px', height: rh + 'px' }); box._reg = reg;
        const same = cv.width === pw && cv.height === ph && cv._key === cache.base.join('/');
        if (cv.width !== pw) cv.width = pw; if (cv.height !== ph) cv.height = ph; cv._key = cache.base.join('/');
        const ctx = Ink.ctx(cv); ctx.setTransform(1, 0, 0, 1, 0, 0);
        if (same && o.rect && !hide && !(o.ctl && o.ctl.sel.size)) { // just the area that changed (e.g. the stroke you lifted the pen from)
          const x = Math.max(0, Math.floor((o.rect.x * k - ox) * dpr) - 4), y = Math.max(0, Math.floor((o.rect.y * k - oy) * dpr) - 4); const w = Math.min(pw - x, Math.ceil(o.rect.w * k * dpr) + 8), h = Math.min(ph - y, Math.ceil(o.rect.h * k * dpr) + 8);
          if (w > 0 && h > 0) ctx.drawImage(cache.cv, x, y, w, h, x, y, w, h); ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr); return;
        }
        ctx.globalCompositeOperation = 'copy'; ctx.drawImage(cache.cv, 0, 0); ctx.globalCompositeOperation = 'source-over';
        ctx.setTransform(dpr, 0, 0, dpr, -ox * dpr, -oy * dpr);
        if (hide) for (const st of strokes) if (hide.has(st)) Ink.stroke(ctx, st, k);
        if (o.ctl && o.ctl.sel.size) { ctx.save(); ctx.globalAlpha = 0.18; for (const it of o.ctl.sel) if (!it.id) { const sp = Object.assign({}, it, { c: '#2F5D8A', w: (it.w || 2) + 7 }); Ink.stroke(ctx, sp, k, sPts(it)); } ctx.restore(); }
      }
    }
    const svg = box.querySelector('svg.dsvg');
    if (svg) {
      svg.setAttribute('viewBox', '0 0 ' + W0 + ' ' + H0);
      svg.innerHTML = Ink.svgInner(ink, o);
      for (const d of svg.querySelectorAll('.dl-t[data-sid]')) { const s = (ink.shapes || []).find(x => x.id === d.dataset.sid); if (s) s._h = d.offsetHeight + 4; }
      // a label longer than its box: shrink the text until it fits (down to 60%)
      for (const d of svg.querySelectorAll('.dl-b')) { const H = parseFloat(d.style.height), W = parseFloat(d.style.width); let fs = parseFloat(d.style.fontSize); if (!H || !fs) continue; const f0 = fs;
        d.style.height = 'auto'; let ch = d.offsetHeight; if (!ch) { d.style.height = H + 'px'; continue; }
        while ((ch > H + 1 || d.scrollWidth > W + 1) && fs > f0 * 0.6) { fs *= 0.92; d.style.fontSize = fs + 'px'; ch = d.offsetHeight; }
        d.style.height = H + 'px'; }
    }
  },
  async png(ink, scale, opts) {
    opts = opts || {};
    const W0 = ink.w || 1000, H0 = ink.h || 420; const k = scale || 1.6;
    if (ink.img) await Ink.imgFor(ink.img).p;
    const cv = document.createElement('canvas'); cv.width = W0 * k; cv.height = H0 * k;
    const ctx = cv.getContext('2d'); Ink.bg(ctx, Object.assign({}, ink, { bg: opts.keepBg ? ink.bg : 'plain' }), cv.width, cv.height, k, false);
    for (const s of ink.strokes || []) Ink.stroke(ctx, s, k);
    const map = Ink.shapeMap(ink);
    for (const s of ink.shapes || []) {
      ctx.save(); ctx.strokeStyle = s.c || '#1B2430'; ctx.lineWidth = (s.sw || 3) * k; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.fillStyle = tint(s.c, 0.12);
      ctx.setTransform(k, 0, 0, k, 0, 0); ctx.lineWidth = s.sw || 3;
      if (s.t === 'tbl') { Ink.tblFix(s); ctx.strokeRect(s.x, s.y, s.w, s.h); for (let i = 1; i < s.rows; i++) { ctx.beginPath(); ctx.moveTo(s.x, s.y + i * s.h / s.rows); ctx.lineTo(s.x + s.w, s.y + i * s.h / s.rows); ctx.stroke(); } for (let j = 1; j < s.cols; j++) { ctx.beginPath(); ctx.moveTo(s.x + j * s.w / s.cols, s.y); ctx.lineTo(s.x + j * s.w / s.cols, s.y + s.h); ctx.stroke(); }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = '#1B2430'; ctx.font = Math.round((s.fs || 20) * k) + 'px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) { const t = plain(s.cells[i][j] || ''); if (!t) continue; const r = Ink.cellRect(s, i, j); ctx.fillText(t.slice(0, 60), (r.x + r.w / 2) * k, (r.y + r.h / 2) * k, (r.w - 6) * k); }
        ctx.restore(); continue; }
      const geo = SHP[s.t] ? shpGeo(s) : null;
      if (geo) geo.d.forEach((d, i) => { const pth = new Path2D(d); if (i === 0 && s.fill && !geo.open) ctx.fill(pth); ctx.stroke(pth); });
      if (LINEY.has(s.t)) { const L = Ink.lineGeo(s, map); ctx.stroke(new Path2D(L.d)); const head = (from, to) => { const hp = Ink.headPath(from, to, s.sw || 3); ctx.beginPath(); ctx.moveTo(hp[0][0], hp[0][1]); ctx.lineTo(hp[1][0], hp[1][1]); ctx.lineTo(hp[2][0], hp[2][1]); ctx.stroke(); }; if (s.t === 'arrow') { head(L.endFrom, L.b); if (s.both) head(L.startFrom, L.a); } }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (s.txt) { ctx.fillStyle = s.t === 'text' ? (s.c || '#1B2430') : '#1B2430'; ctx.font = Math.round((s.fs || 22) * k) + 'px Georgia, serif'; const t = plain(s.txt).slice(0, 80); const b = BOXY.has(s.t) ? Ink.boxOf(s) : null;
        if (b) { const r = Ink.textRect(s); const fs = (s.fs || 22) * k, lh = fs * 1.3, W = Math.max(20, r.w * k); const lines = []; for (const para of plain(s.txt).split('\n')) { let cur = ''; for (const w of para.split(/\s+/)) { const tryL = cur ? cur + ' ' + w : w; if (cur && ctx.measureText(tryL).width > W) { lines.push(cur); cur = w; } else cur = tryL; } lines.push(cur); }
          ctx.textAlign = s.t === 'text' ? 'left' : 'center'; ctx.textBaseline = 'top'; const y0 = s.t === 'text' ? (r.y + 4) * k : (r.y + r.h / 2) * k - lines.length * lh / 2; lines.forEach((l, i) => ctx.fillText(l, (s.t === 'text' ? r.x : r.x + r.w / 2) * k, y0 + i * lh, W)); }
        else { const L = Ink.lineGeo(s, map); ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillText(t, L.mid[0] * k, (L.mid[1] - 6) * k); } }
      ctx.restore();
    }
    if (opts.canvas) return cv;
    return await new Promise(r => cv.toBlob(r, 'image/png'));
  },
  // ---- LaTeX: TikZ picture (text in shapes becomes real LaTeX)
  tikz(ink, conv) {
    const W = ink.w || 1000; const map = Ink.shapeMap(ink); let y0 = 1e9, y1 = -1e9, x0 = 1e9, x1 = -1e9;
    const grow = (b) => { x0 = Math.min(x0, b.x); x1 = Math.max(x1, b.x + b.w); y0 = Math.min(y0, b.y); y1 = Math.max(y1, b.y + b.h); };
    for (const s of ink.strokes || []) grow(Ink.bboxOf(s, ink)); for (const s of ink.shapes || []) grow(Ink.bboxOf(s, ink));
    if (x1 < x0) return '';
    const f = (0.9 / W); const n = (v) => (Math.round(v * 10) / 10).toString();
    const cols = {}; const col = (c) => { const key = (c || '#1B2430').replace('#', '').toUpperCase(); if (!cols[key]) cols[key] = 'inkc' + Object.keys(cols).length; return cols[key]; };
    const lw = (w) => (w * 0.39).toFixed(2) + 'pt';
    let body = '';
    for (const s of ink.strokes || []) {
      const p = sPts(s); const pts = []; for (let i = 0; i < p.length; i += 3) pts.push([p[i], p[i + 1]]);
      const simp = Ink.rdp(pts, 1.2); if (!simp.length) continue;
      if (simp.length === 1) { body += '\\fill[' + col(s.c) + '] (' + n(simp[0][0]) + ',' + n(simp[0][1]) + ') circle (' + lw((s.w || 2) / 2) + ');\n'; continue; }
      body += '\\draw[' + col(s.c) + ',line width=' + lw(s.w || 2) + ',line cap=round,line join=round' + (s.t === 'hl' ? ',opacity=.3' : '') + '] plot[smooth,tension=.5] coordinates {' + simp.map(q => '(' + n(q[0]) + ',' + n(q[1]) + ')').join(' ') + '};\n';
    }
    const lab = (s) => conv(s.txt || '');
    for (const s of ink.shapes || []) {
      const c = col(s.c); const st = c + ',line width=' + lw(s.sw || 3) + (s.fill ? ',fill=' + c + '!12' : '');
      const tw = (w) => 'text width=' + (Math.max(20, w - 12) * f).toFixed(3) + '\\linewidth';
      if (s.t === 'tbl') { Ink.tblFix(s); body += '\\draw[' + st + '] (' + n(s.x) + ',' + n(s.y) + ') rectangle (' + n(s.x + s.w) + ',' + n(s.y + s.h) + ');\n';
        for (let i = 1; i < s.rows; i++) body += '\\draw[' + c + ',line width=' + lw((s.sw || 3) * 0.6) + '] (' + n(s.x) + ',' + n(s.y + i * s.h / s.rows) + ') -- (' + n(s.x + s.w) + ',' + n(s.y + i * s.h / s.rows) + ');\n';
        for (let j = 1; j < s.cols; j++) body += '\\draw[' + c + ',line width=' + lw((s.sw || 3) * 0.6) + '] (' + n(s.x + j * s.w / s.cols) + ',' + n(s.y) + ') -- (' + n(s.x + j * s.w / s.cols) + ',' + n(s.y + s.h) + ');\n';
        for (let i = 0; i < s.rows; i++) for (let j = 0; j < s.cols; j++) { const t = s.cells[i][j]; if (!t) continue; const r = Ink.cellRect(s, i, j); body += '\\node[' + tw(r.w) + ',align=center,font=\\footnotesize] at (' + n(r.x + r.w / 2) + ',' + n(r.y + r.h / 2) + ') {' + conv(t) + '};\n'; }
        continue; }
      const geo = SHP[s.t] ? shpGeo(s) : null;
      if (geo) { if (s.t === 'frame' || s.t === 'donut') body += '\\draw[' + st + ',even odd rule,line join=round] ' + geo.d.map(d => pathTikz(d, n)).join(' ') + ';\n'; else geo.d.forEach((d, i) => { body += '\\draw[' + (i === 0 && !geo.open ? st : c + ',line width=' + lw(s.sw || 3)) + ',line join=round,line cap=round] ' + pathTikz(d, n) + ';\n'; }); }
      if (LINEY.has(s.t)) { const L = Ink.lineGeo(s, map); body += '\\draw[' + c + ',line width=' + lw(s.sw || 3) + (s.t === 'arrow' ? (s.both ? ',{Stealth}-{Stealth}' : ',-{Stealth}') : '') + (s.dash ? ',dashed' : '') + ',line join=round] ' + pathTikz(L.d, n) + ';\n';
        if (s.txt) body += '\\node[fill=white,inner sep=1pt,font=\\footnotesize,text=' + c + '] at (' + n(L.mid[0]) + ',' + n(L.mid[1]) + ') {' + lab(s) + '};\n'; }
      if (s.txt && BOXY.has(s.t) && s.t !== 'text') { const r = Ink.textRect(s); body += '\\node[' + tw(r.w + 12) + ',align=center,font=\\footnotesize] at (' + n(r.x + r.w / 2) + ',' + n(r.y + r.h / 2) + ') {' + lab(s) + '};\n'; }
      if (s.t === 'text' && s.txt) body += '\\node[anchor=north west,inner sep=0pt,' + tw(s.w + 12) + ',align=left,font=\\footnotesize,text=' + c + '] at (' + n(s.x) + ',' + n(s.y) + ') {' + lab(s) + '};\n';
    }
    const defs = Object.entries(cols).map(([hex, name]) => '\\definecolor{' + name + '}{HTML}{' + hex + '}').join('');
    return '{' + defs + '\\begin{tikzpicture}[x=' + f.toFixed(6) + '\\linewidth,y=-' + f.toFixed(6) + '\\linewidth]\n' + body + '\\end{tikzpicture}}';
  },
  rdp(pts, eps) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1; const st = [[0, pts.length - 1]];
    while (st.length) { const [a, b] = st.pop(); let md = 0, mi = -1; for (let i = a + 1; i < b; i++) { const d = Ink.segDist(pts[i], pts[a], pts[b]); if (d > md) { md = d; mi = i; } } if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); } }
    return pts.filter((_, i) => keep[i]);
  },
  // ---- shape recognition: hold the pen still for a moment at the end of a stroke
  recognize(p) {
    const n = p.length / 3; if (n < 6) return null;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, L = 0;
    for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); if (i) L += Math.hypot(p[i] - p[i - 3], p[i + 1] - p[i - 2]); }
    const W = x1 - x0, H = y1 - y0; const M = Math.max(W, H); if (M < 24) return null;
    const a = [p[0], p[1]], b = [p[p.length - 3], p[p.length - 2]]; const d0 = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let dev = 0; for (let i = 0; i < p.length; i += 3) dev = Math.max(dev, Ink.segDist([p[i], p[i + 1]], a, b));
    if (d0 > 0.75 * L && dev < 0.08 * d0 + 4) { if (d0 < 120) return null; return { t: 'line', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }; }
    if (d0 < 0.3 * M && L > 1.8 * M && M >= 60) {
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, ra = Math.max(4, W / 2), rb = Math.max(4, H / 2); let eE = 0, rE = 0;
      for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; eE += Math.abs(Math.hypot((x - cx) / ra, (y - cy) / rb) - 1); rE += Math.min(Math.abs(x - x0), Math.abs(x - x1), Math.abs(y - y0), Math.abs(y - y1)) / Math.min(ra, rb); }
      eE /= n; rE /= n;
      if (Math.min(eE, rE) > 0.3) return null;
      return { t: rE < eE ? 'rect' : 'ellipse', x: x0, y: y0, w: W, h: H };
    }
    return null;
  },
  erase(ink, q, r, out) {
    r = r || 10; const before = ink.strokes.length + ink.shapes.length; const map = Ink.shapeMap(ink);
    { const keep = []; for (const s of ink.strokes) { const bb = s._bb || Ink.bboxOf(s, ink); if (q[0] < bb.x - r || q[0] > bb.x + bb.w + r || q[1] < bb.y - r || q[1] > bb.y + bb.h + r || !Ink.hitStroke(s, q[0], q[1], r)) keep.push(s); else if (out) out.push([keep.length, s]); } if (keep.length !== ink.strokes.length) ink.strokes = keep; }
    if (!ink.shapes.length) return before !== ink.strokes.length;
    ink.shapes = ink.shapes.filter(s => !(s.t !== 'text' || !s.txt ? Ink.hitShapeEdge(s, q[0], q[1], r, map) : Ink.hitShape(s, q[0], q[1], 0, map)));
    const gone = new Set(Object.keys(map).filter(id => !ink.shapes.find(s => s.id === id)));
    if (gone.size) for (const s of ink.shapes) { if (gone.has(s.a1)) Ink.unbind(s, 1, map); if (gone.has(s.a2)) Ink.unbind(s, 2, map); }
    return before !== ink.strokes.length + ink.shapes.length;
  },
  hitShapeEdge(s, x, y, r, map) {
    if (LINEY.has(s.t)) return Ink.hitShape(s, x, y, r, map);
    const b = Ink.boxOf(s); const inO = x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r; const inI = x > b.x + r && x < b.x + b.w - r && y > b.y + r && y < b.y + b.h - r;
    return inO && (!inI || s.t === 'text');
  },
  unbind(s, which, map) { const [a, b] = Ink.ends(s, map); if (which === 1) { s.x1 = a[0]; s.y1 = a[1]; delete s.a1; delete s.f1; } else { s.x2 = b[0]; s.y2 = b[1]; delete s.a2; delete s.f2; } },
  boxAt(ink, x, y, not, pad) { const e = pad == null ? 6 : pad; const sh = ink.shapes || []; for (let i = sh.length - 1; i >= 0; i--) { const s = sh[i]; if (s === not || !BOXY.has(s.t)) continue; const b = Ink.boxOf(s); if (x >= b.x - e && x <= b.x + b.w + e && y >= b.y - e && y <= b.y + b.h + e) return s; } return null; },
  sizeWarn(b) { if (b._warned || Store.mode === 'db') return; /* big drawings are stored in chunks: no size limit */ const k = b.ink || {}; const ns = (k.strokes || []).length, last = SZN.get(b) || 0; if (ns - last < 25 && ns >= last) return; SZN.set(b, ns); let n = 2000 + 220 * (k.shapes || []).length; for (const st of k.strokes || []) n += (st.z ? st.z.length : (st.p ? st.p.length * 4 : 0)) + 56; if (n > 200000 && !b._warned) { b._warned = true; toast(b.type === 'page' ? 'This page is getting very full — continue on a new page.' : 'This drawing is getting large — add another drawing block for more.'); } },
  // ---- html
  boxHtml(b, cls) { return '<div class="drawbox ' + (cls || '') + '" data-ink="' + esc(b.id) + '" data-tool="' + esc(Ink.tool) + '"><canvas></canvas><svg class="dsvg" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg></div>'; },
  lastPut: lsGet('nb.lastPut') || lsGet('nb.lastShape') || 'rect',
  lineIcon(t) { const d = { line: 'M3 17 L17 3', arrow: 'M3 17 L16 4 M9 4 L16 4 L16 11', dbl: 'M4 16 L16 4 M10 4 L16 4 L16 10 M4 10 L4 16 L10 16', curve: 'M3 17 C3 8 9 4 16 4 M11 2 L16 4 L13 9', elbow: 'M3 16 L10 16 L10 4 L16 4 M13 1.5 L16 4 L13 6.5' }[t]; return '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; },
  // the same row everywhere (handwriting pages, scratch paper, drawings in a note): what you write with, what you put in, how it looks
  IC: (() => { const i = d => '<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>'; return {
    select: i('<path d="M5 3.5 15.5 10l-4.6 1.2L8.6 16z"/>'), lasso: i('<path d="M10 3c5 0 8 2.5 7 6-1 3.5-6 4-9.5 3C4 11 2 9 3 6.5 4 4 7 3 10 3Z" stroke-dasharray="2.6 2.400"/><path d="M7 12c-1 2 0 4 2 5"/>'), pen: i('<path d="m13 3.5 3.5 3.5L7.5 16H4v-3.5z"/><path d="m11 5.5 3.5 3.5"/>'),
    hl: i('<path d="M6 12 12 3.5l4 3L10 15z" fill="var(--ihl,#FFE45C)"/><path d="M6 12 4.5 16.5 10 15"/>'), erase: i('<path d="m11.5 4 4.5 4.5-7 7H6.5l-3-3z"/><path d="m7.5 8 4.5 4.5M9 15.5h7"/>'), text: i('<path d="M4.5 5V4h11v1M10 4v12M8 16h4"/>'), tbl: i('<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8h14M3 12h14M8 4v12"/>'), cbox: i('<path d="M4 4.5h12v9H9.5L6 16.5v-3H4z"/>') }; })(),
  toolBtn(id, title) { return '<button class="btn ib' + (Ink.tool === id ? ' on' : '') + '" data-it="' + id + '" title="' + esc(title) + '" aria-label="' + esc(title.split(' (')[0]) + '">' + Ink.IC[id] + '</button>'; },
  putIcon() { const t = Ink.tool, last = Ink.lastPut; return { on: isPutTool(t), html: (isPutTool(t) ? putIcon(t) : putIcon(last)) + '<i class="car">▾</i>' }; },
  dotHtml() { const hl = Ink.tool === 'hl', d = 7 + [1.6, 2.4, 3.6].indexOf(Ink.size) * 4; return '<i class="inkdot" style="width:' + d + 'px;height:' + d + 'px;background:' + (hl ? Ink.hlColor : Ink.color) + '"></i><i class="car">▾</i>'; },
  swHtml(n) { const sw = (k, cls, l, cur, name) => l.map((c, i) => (n && ![0, 2, 3].includes(i) && k === 'ic') || (n && i > 2 && k === 'hc') ? '' : '<button class="sw ' + cls + (cur === c ? ' on' : '') + '" data-' + k + '="' + c + '" style="background:' + c + '" title="' + name[i] + '" aria-label="' + name[i] + '"></button>').join('');
    return sw('ic', 'inkc', INK_COLORS, Ink.color, ['Black', 'Grey', 'Blue', 'Red', 'Green', 'Purple', 'Orange']) + sw('hc', 'hlc', HL_COLORS, Ink.hlColor, ['Yellow', 'Green', 'Pink', 'Blue', 'Orange']); },
  toolsHtml() {
    const tb = Ink.toolBtn, put = Ink.putIcon();
    return tb('pen', 'Pen (P) · hold still at the end of a stroke to snap it to a line, box or circle') + tb('hl', 'Highlighter (H)') + tb('erase', 'Eraser (E) · or the eraser end of your pen') + tb('lasso', 'Lasso (S) · circle ink to move, resize or recolour it') + tb('select', 'Select and move shapes (V)') +
      '<span class="vsep"></span>' + Ink.swHtml(1) + '<button class="btn ib drop" data-ia="look" title="Colour and thickness" aria-label="Colour and thickness" aria-haspopup="true">' + Ink.dotHtml() + '</button>' +
      '<span class="vsep"></span>' + tb('text', 'Text box (T) · or double-click anywhere') + '<button class="btn ib drop' + (put.on ? ' on' : '') + '" data-ia="shapes" title="Shapes, lines and tables" aria-label="Shapes, lines and tables" aria-haspopup="true">' + put.html + '</button>' +
      '<button class="btn ib inkpaste" data-ia="paste" title="Paste what you copied (⌘V)"' + (Ink.clip ? '' : ' hidden') + '>Paste</button>' +
      (INK_TOUCH ? '<button class="btn ib fingr' + (Ink.penOnly ? '' : ' on') + '" data-ia="finger" aria-pressed="' + !Ink.penOnly + '" title="Draw with finger: when off, a finger scrolls and only the stylus (or mouse) draws" aria-label="Draw with finger">✋</button>' : '');
  },
  // colour, thickness and fill, for the tool in use and for what's selected
  lookPop(a, bar, ctlFor) {
    const was = document.querySelector('.inkpop'); closePops(); if (was) return; const p = document.createElement('div'); p.className = 'pop inkpop'; p.dataset.tool = Ink.tool; const ctl = ctlFor(), sel = ctl && ctl.sel.size;
    p.innerHTML = '<div class="iprow">' + Ink.swHtml() + '</div><div class="iprow">' + [1.6, 2.4, 3.6].map((v, i) => '<button class="btn ib' + (Ink.size === v ? ' on' : '') + '" data-is="' + v + '" title="' + ['Thin', 'Medium', 'Thick'][i] + '" aria-label="' + ['Thin', 'Medium', 'Thick'][i] + '"><i class="dotw" style="width:' + (4 + i * 4) + 'px;height:' + (4 + i * 4) + 'px"></i></button>').join('') +
      '<span class="grow"></span><button class="btn ib' + (Ink.fill && !sel ? ' on' : '') + '" data-ia="fill" title="Fill shapes with a light tint">Fill shapes</button></div>';
    document.body.appendChild(p); Ink.popAt(p, a); p.addEventListener('click', e => { Ink.onBar(e, p, ctlFor); if (e.target.closest('[data-ic],[data-hc]')) p.remove(); });
  },
  popAt(p, a) {
    const r = a.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(window.innerWidth - p.offsetWidth - 8, r.left)) + 'px'; let y = r.bottom + 6; if (y + p.offsetHeight > window.innerHeight - 8) y = Math.max(8, r.top - p.offsetHeight - 6); p.style.top = y + 'px';
    p.addEventListener('mousedown', e => e.preventDefault());
    setTimeout(() => document.addEventListener('pointerdown', function off(ev) { if (!p.contains(ev.target)) { if (!a.contains(ev.target)) p.remove(); document.removeEventListener('pointerdown', off, true); } }, true), 0);
  },
  // what you set once, in the ⋯ of a drawing or the scratch paper
  setupItems(ink, setBg) { return [{ head: 'Paper' }].concat([['plain', 'Blank'], ['lines', 'Lined'], ['grid', 'Grid']].map(([v, l]) => ({ html: l + ((ink.bg || 'plain') === v ? '<small>✓</small>' : ''), fn: () => setBg(v) })), [{ sep: true }, { html: 'Stylus only<small>' + (Ink.penOnly ? 'on' : 'off') + ' · a finger scrolls</small>', fn: () => { Ink.penOnly = !Ink.penOnly; lsSet('nb.penOnly', Ink.penOnly ? '1' : '0'); Ink.syncBars(); } }]); },
  // small toolbar that floats just above whatever is selected (no layout jumps)
  placeFloat(ctl, ink) {
    const fl = ctl.float; if (!fl) return;
    const items = [...ctl.sel]; if (!items.length || ctl.label) { fl.hidden = true; return; }
    const k = ctl.box._k || 1; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const it of items) { const b = Ink.bboxOf(it, ink); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    const hasLine = items.some(x => x.id && LINEY.has(x.t)), hasShape = items.some(x => x.id), hasTbl = items.length === 1 && items[0].t === 'tbl';
    const key = hasLine + '|' + hasShape + '|' + hasTbl;
    if (fl.dataset.key !== key) { fl.dataset.key = key; fl.innerHTML = (hasLine ? '<button data-ia="style" title="Straight → curved → elbow">∿</button><button data-ia="head" title="Arrowheads: none → one end → both">→⇆</button><button data-ia="dash" title="Dashed">┄</button>' : '') + (hasShape ? '<button data-ia="fsm" title="Smaller text">A−</button><button data-ia="fsp" title="Larger text">A+</button><button data-ia="fill" title="Fill on / off">Fill</button>' : '') + (hasTbl ? '<button data-ia="trow+" title="Add a row">+Row</button><button data-ia="tcol+" title="Add a column">+Col</button><button data-ia="trow-" title="Remove the last row">−Row</button><button data-ia="tcol-" title="Remove the last column">−Col</button><button data-ia="thead" title="Header row on / off">Head</button>' : '') + '<button data-ia="copy" title="Copy (⌘C) — paste on any page with ⌘V or Paste">Copy</button><button data-ia="cut" title="Cut (⌘X)">Cut</button><button data-ia="dup" title="Duplicate (⌘D)">⧉</button><button data-ia="front" title="Bring to front">⤒</button><button data-ia="del" title="Delete (Del)">🗑</button>'; }
    fl.hidden = false;
    const W = ctl.box.clientWidth, H = ctl.box.clientHeight; const fw = fl.offsetWidth || 200, fh = fl.offsetHeight || 30;
    let top = y0 * k - fh - 10; if (top < 2) top = Math.min(H - fh - 2, y1 * k + 10);
    fl.style.left = Math.max(2, Math.min(W - fw - 2, (x0 + x1) / 2 * k - fw / 2)) + 'px'; fl.style.top = Math.max(2, top) + 'px';
  },
  shapePicker(anchor) {
    closePops();
    const p = document.createElement('div'); p.className = 'pop shpgrid';
    const cell = (k, l, ic) => '<button data-shp="' + k + '" title="' + esc(l) + '" aria-label="' + esc(l) + '"' + (Ink.tool === k ? ' class="on"' : '') + '>' + ic + '</button>';
    p.innerHTML = '<div class="sgh">Lines and tables</div><div class="sgg">' + Object.entries(LINE_TOOLS).map(([k, v]) => cell(k, v[0], Ink.lineIcon(k))).join('') + cell('tbl', 'Table: drag it out, then double-click a cell to type', Ink.IC.tbl) + '</div>' +
      SHP_CATS.map(cat => '<div class="sgh">' + esc(cat) + '</div><div class="sgg">' + Object.entries(SHP).filter(([k, v]) => v[1] === cat).map(([k, v]) => cell(k, v[0], shpIcon(k, 22))).join('') + '</div>').join('');
    document.body.appendChild(p); Ink.popAt(p, anchor);
    p.addEventListener('click', e => { const b = e.target.closest('[data-shp]'); if (!b) return; Ink.lastPut = b.dataset.shp; lsSet('nb.lastPut', Ink.lastPut); Ink.setTool(Ink.lastPut); p.remove(); });
  },
  editorHtml(b) {
    const ink = Ink.data(b);
    return '<div class="ed inked"><div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="block">' + Ink.toolsHtml() + Ink.toolBtn('cbox', 'Comment on an area: drag a box around it') +
      '<span class="grow"></span><button class="btn ib" data-ia="setup" title="Paper and stylus" aria-label="Paper and stylus" aria-haspopup="true">⋯</button><button class="btn" data-ia="ai" title="Type out the handwriting, or tidy the sketch into a clean diagram">Convert ▾</button><button class="btn go" data-ia="done">Done</button></div>' +
      // the toolbar floats above the drawing and the caption sits where it always is, so nothing jumps when you click in
      '<figure class="inkfig edfig"><div class="dwrap">' + Ink.boxHtml(b, 'edit') + '<div class="dgrow" title="Drag to make the drawing taller or shorter"></div></div><figcaption><b>' + esc(((state.nums[b.id] || {}).label) || 'Figure') + '.</b> <span class="rt ip-cap" contenteditable="true" spellcheck="true" data-field="cap" data-single="1" data-ph="Add a caption (optional, math works)">' + RT.html(ink.cap || '') + '</span></figcaption></figure></div>';
  },
  syncBars() {
    document.querySelectorAll('.inkbar,.inkpop').forEach(bar => {
      bar.querySelectorAll('[data-it]').forEach(x => x.classList.toggle('on', x.dataset.it === Ink.tool));
      bar.querySelectorAll('[data-ic]').forEach(x => x.classList.toggle('on', x.dataset.ic === Ink.color));
      bar.querySelectorAll('[data-hc]').forEach(x => x.classList.toggle('on', x.dataset.hc === Ink.hlColor)); bar.dataset.tool = Ink.tool;
      const pb = bar.querySelector('[data-ia="paste"]'); if (pb) pb.hidden = !Ink.clip;
      bar.querySelectorAll('[data-is]').forEach(x => x.classList.toggle('on', +x.dataset.is === Ink.size));
      const f = bar.querySelector('[data-ia="fill"]'); if (f) f.classList.toggle('on', Ink.fill);
      bar.querySelectorAll('[data-ia="finger"]').forEach(x => { x.classList.toggle('on', !Ink.penOnly); x.setAttribute('aria-pressed', String(!Ink.penOnly)); }); bar.querySelectorAll('input[data-ia="penonly"]').forEach(x => { x.checked = Ink.penOnly; }); bar.querySelectorAll('input[data-ia="snap"]').forEach(x => { x.checked = Ink.snapPages; });
      const sb = bar.querySelector('[data-ia="shapes"]'); if (sb) { const put = Ink.putIcon(); sb.classList.toggle('on', put.on); sb.innerHTML = put.html; }
      const lk = bar.querySelector('[data-ia="look"]'); if (lk) lk.innerHTML = Ink.dotHtml(); bar.style.setProperty('--ihl', Ink.hlColor);
    });
  },
  // ---- interaction
  wire(el, id, mode) {
    const box = el.querySelector('.drawbox'); if (!box) return null;
    const B = () => inkB(id);
    const I = () => Ink.data(B());
    const ctl = { id, box, mode, sel: new Set(), temp: null, marquee: null, label: null,
      repaint() { const b = B(); if (!b) return; if (!box.isConnected) { if (!ctl._raf) ctl._raf = requestAnimationFrame(() => { ctl._raf = 0; if (box.isConnected) ctl.repaint(); }); return; } const ink = Ink.data(b); for (const it of [...ctl.sel]) if (!ink.strokes.includes(it) && !ink.shapes.includes(it)) ctl.sel.delete(it); Ink.paint(box, ink, { ctl, hide: ctl.hide }); Ink.placeFloat(ctl, ink); },
      repaintRect(bb) { if (ctl._rs) return; requestAnimationFrame(() => { const b = B(); if (!b || !box.isConnected) return; if (ctl._rs) return; Ink.paint(box, Ink.data(b), { ctl, hide: ctl.hide, rect: bb }); }); },
      repaintSoon() { if (ctl._rs) return; ctl._rs = requestAnimationFrame(() => { ctl._rs = 0; ctl.repaint(); }); },
      save(label, before) { const b = B(); if (!b) return; if (Ink.ext[id]) { if (b._save) b._save(); return; } Store.saveBlock(state.docId, b, 1500); if (before) record(label, before, [id]); Ink.sizeWarn(b); }
    };
    Ink.ctl[id] = ctl; box.tabIndex = 0; box.dataset.tool = Ink.tool;
    const fl = document.createElement('div'); fl.className = 'inkfloat'; fl.hidden = true; box.appendChild(fl); ctl.float = fl;
    fl.addEventListener('pointerdown', e => { e.stopPropagation(); e.preventDefault(); });
    fl.addEventListener('click', e => { Ink.active = ctl; Ink.onBar(e, fl, () => ctl); });
    ctl.repaint();
    const bar = mode === 'block' ? el.querySelector('.inkbar') : null;
    if (bar) {
      bar.addEventListener('mousedown', e => { if (!e.target.closest('select,input')) e.preventDefault(); });
      bar.addEventListener('click', e => { Ink.active = ctl; Ink.onBar(e, bar, () => ctl); });
    }
    let act = null, lastTap = { t: 0, x: -99, y: -99 }, lastDot = null;
    // a thin overlay canvas shows the tip of the stroke right under the pen, using the browser's predicted pen positions
    box.addEventListener('pointerdown', () => { Ink.flushScale(ctl); Ink.finishJob(box); }, true);
    // two fingers = pinch / scroll, never ink: a second finger cancels whatever the first one started (and its half-drawn line)
    const fingers = new Set();
    box.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || Ink.palm(e)) return; fingers.add(e.pointerId); if (fingers.size >= 2) { box._pinch = true; if (act) ctl.cancel(); } }, true);
    const lift = e => { if (e.pointerType !== 'touch') return; fingers.delete(e.pointerId); if (!fingers.size) box._pinch = false; };
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => box.addEventListener(t, lift, true));
    // a tiny canvas that follows the pen tip (a full-page overlay would cost a whole-page repaint every frame)
    const TIP = 96;
    const live = () => { let c = box._live; if (!c || !c.isConnected) { c = box._live = document.createElement('canvas'); c.className = 'livecv'; c._x = c.getContext('2d'); box.appendChild(c); }
      const d = Math.min(window.devicePixelRatio || 1, 2.5); const W = Math.round(TIP * d); if (c.width !== W) { c.width = W; c.height = W; c.style.width = TIP + 'px'; c.style.height = TIP + 'px'; } c._d = d; return c; };
    const liveClear = () => { const c = box._live; if (c && c._r) { c._x.setTransform(1, 0, 0, 1, 0, 0); c._x.clearRect(0, 0, c.width, c.height); c._r = null; } };
    // Chrome/Edge (Windows): the system draws the last bit of ink to the pen tip itself, ahead of the page
    const presenter = () => { if (box._presAsk) return box._pres; box._presAsk = true; try { if (navigator.ink && navigator.ink.requestPresenter) navigator.ink.requestPresenter({ presentationArea: box.querySelector('canvas') }).then(pr => { box._pres = pr; }, () => {}); } catch (er) {} return null; };
    // add the new pen positions to the stroke and draw them straight onto the page
    const strokeMove = (e) => {
      const s = act.s, k = box._k || 1; const rc = act.rc || (act.rc = box.getBoundingClientRect()), kk = rc.width / VW(I());
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; const list = evs && evs.length ? evs : [e];
      const ctx = act.ctx || (act.ctx = Ink.ctx(box.querySelector('canvas'))); let far = false; const p = s.p; const tol = 0.9 / Math.max(0.5, Math.min(2, k));
      for (const ev of list) {
        const x = (ev.clientX - rc.left) / kk, y = (ev.clientY - rc.top) / kk, pr = Math.round((ev.pointerType === 'pen' && ev.pressure ? ev.pressure : 0.5) * 100); const n = p.length;
        const dd = Math.hypot(x - p[n - 3], y - p[n - 2]); if (dd < tol) continue; if (dd > 2.5) far = true;
        p.push(x, y, Math.round(p[n - 1] * 0.6 + pr * 0.4));
        Ink.stroke(ctx, { t: s.t, c: s.c, w: s.w }, k, p.slice(-9), true);
      }
      return far;
    };
    // the canvas stops half a sample behind the pen (curves run through midpoints): fill that gap exactly, no guessing ahead
    const tipFill = (e) => {
      const s = act.s; if (s.t !== 'pen') return; const k = box._k || 1; const p = s.p, n = p.length;
      if (n < 6) return; const lc = live(), x = lc._x, d = lc._d; liveClear();
      const pts = p.slice(n - 6); const cx = (pts[0] + pts[3]) / 2 * k, cy = (pts[1] + pts[4]) / 2 * k; const ox = Math.round(cx - TIP / 2), oy = Math.round(cy - TIP / 2);
      lc.style.transform = 'translate(' + ox + 'px,' + oy + 'px)'; x.setTransform(d, 0, 0, d, -ox * d, -oy * d); Ink.stroke(x, { t: 'pen', c: s.c, w: s.w }, k, pts, false); lc._r = 1;
    };
    const delegate = (e) => { const pres = box._pres, s = act.s; if (!pres || s.t !== 'pen') return; const k = box._k || 1, p = s.p; try { pres.updateInkTrailStartPoint(e, { color: s.c, diameter: Math.max(1, s.w * k * (0.45 + (p[p.length - 1] / 100) * 1.1)) }); } catch (er) {} };
    // Chrome: pen positions as soon as the tablet reports them (not batched per frame)
    if ('onpointerrawupdate' in window) box.addEventListener('pointerrawupdate', e => { if (!act || act.k !== 'stroke' || act.snap || e.pointerId !== act.pid) return; act.raw = true; if (strokeMove(e)) act.far = true; tipFill(e); });
    const P = (e) => { const r = box.getBoundingClientRect(); const k = r.width / VW(I()); return [(e.clientX - r.left) / k, (e.clientY - r.top) / k, Math.round((e.pointerType === 'pen' && e.pressure ? e.pressure : 0.5) * 100)]; };
    const add = (s) => { I().shapes.push(s); return s; };
    const handleAt = (q) => { const k = box._k || 1; if (ctl.sel.size !== 1) return null; const it = [...ctl.sel][0]; const hs = Ink.handles(it, I()); for (let i = 0; i < hs.length; i++) if (Math.abs(hs[i][0] - q[0]) < 9 / k && Math.abs(hs[i][1] - q[1]) < 9 / k) return { it, i }; return null; };
    const geom = (it) => it.id ? JSON.parse(JSON.stringify({ x: it.x, y: it.y, w: it.w, h: it.h, x1: it.x1, y1: it.y1, x2: it.x2, y2: it.y2 })) : sPts(it).slice();
    const moveTo = (it, g, dx, dy, final) => {
      if (it.id) { if (BOXY.has(it.t)) { it.x = g.x + dx; it.y = g.y + dy; } else { if (!it.a1) { it.x1 = g.x1 + dx; it.y1 = g.y1 + dy; } if (!it.a2) { it.x2 = g.x2 + dx; it.y2 = g.y2 + dy; } } return; }
      const a = g.map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v); if (final) setPts(it, a); else { if (it.p) it.p = a; else it._p = a; delete it._bb; }
    };
    const scaleTo = (it, g, ox, oy, sx, sy, final) => {
      if (it.id) { if (BOXY.has(it.t)) { it.x = ox + (g.x - ox) * sx; it.y = oy + (g.y - oy) * sy; it.w = Math.max(4, g.w * sx); it.h = it.t === 'text' ? g.h : Math.max(4, g.h * sy); } else { if (!it.a1) { it.x1 = ox + (g.x1 - ox) * sx; it.y1 = oy + (g.y1 - oy) * sy; } if (!it.a2) { it.x2 = ox + (g.x2 - ox) * sx; it.y2 = oy + (g.y2 - oy) * sy; } } return; }
      const a = g.map((v, i) => i % 3 === 0 ? Math.round((ox + (v - ox) * sx) * 10) / 10 : i % 3 === 1 ? Math.round((oy + (v - oy) * sy) * 10) / 10 : v); if (final) setPts(it, a); else { if (it.p) it.p = a; else it._p = a; delete it._bb; }
    };
    const inBox = (q, g, pad) => g && q[0] >= g.x - pad && q[0] <= g.x + g.w + pad && q[1] >= g.y - pad && q[1] <= g.y + g.h + pad;
    ctl.cancel = () => { if (!act) return; if (act.k === 'stroke') { act = null; state.inkActive = false; liveClear(); ctl.temp = null; ctl.repaint(); } else end(null); };
    const begin = () => snap([id]);
    // typing in a shape happens right inside it (like Google Drawings): no box, same font, centred where the text will sit
    const editLabel = (s, before, initial) => {
      if (ctl.label) commitLabel();
      ctl.sel = new Set([s]); s._editing = true; ctl.repaint(); Ink.syncBars();
      const k = box._k || 1; const map = Ink.shapeMap(I());
      const wrap = document.createElement('div'); wrap.className = 'dlabel-wrap ' + (s.t === 'text' ? 't' : LINEY.has(s.t) ? 'a' : 'b');
      if (s.t === 'tbl') { Ink.tblFix(s); s._cell = s._cell || [0, 0]; }
      const ed = RT.make(s.t === 'tbl' ? (s.cells[s._cell[0]][s._cell[1]] || '') : (s.txt || ''), { ph: s.t === 'text' ? 'Text' : '', cls: 'dlabel-ed' });
      let r;
      if (s.t === 'tbl') { const c0 = Ink.cellRect(s, s._cell[0], s._cell[1]); r = { x: c0.x + 4, y: c0.y + 2, w: c0.w - 8, h: c0.h - 4 }; }
      else if (LINEY.has(s.t)) { const g = Ink.lineGeo(s, map); r = { x: g.mid[0] - 150, y: g.mid[1] - 18, w: 300, h: 36 }; }
      else r = s.t === 'text' ? { x: s.x, y: s.y, w: s.w, h: 0 } : Ink.textRect(s);
      Object.assign(wrap.style, { left: (r.x * k) + 'px', top: (r.y * k) + 'px', width: (r.w * k) + 'px', height: r.h ? (r.h * k) + 'px' : 'auto' });
      Object.assign(ed.style, { fontSize: ((LINEY.has(s.t) ? 0.9 : 1) * (s.fs || (s.t === 'tbl' ? 20 : 22)) * k) + 'px', color: s.t === 'text' || LINEY.has(s.t) ? (s.c || '#1B2430') : '#1B2430' });
      wrap.appendChild(ed); box.appendChild(wrap); ctl.label = { s, ed, wrap, before: before || begin() };
      ed.focus({ preventScroll: true }); RT.setSel(ed, ed.value.length); if (initial) RT.insert(ed, initial);
      ed.addEventListener('keydown', ev => { ev.stopPropagation();
        if (s.t === 'tbl' && (ev.key === 'Tab' || (ev.key === 'Enter' && !ev.shiftKey))) { ev.preventDefault(); const b0 = ctl.label && ctl.label.before; commitLabel(true); let [i, j] = s._cell; if (ev.key === 'Tab') { j += ev.shiftKey ? -1 : 1; if (j >= s.cols) { j = 0; i++; } if (j < 0) { j = s.cols - 1; i--; } } else i++; if (i >= 0 && i < s.rows) { s._cell = [i, j]; editLabel(s, b0); } else { ctl.repaint(); ctl.save('table', b0); } return; }
        if (ev.key === 'Escape' || ((ev.key === 'Enter') && !ev.shiftKey && s.t !== 'text') || (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey))) { ev.preventDefault(); commitLabel(); box.focus({ preventScroll: true }); } });
      ed.addEventListener('focusout', () => { setTimeout(() => { if (ctl.label && ctl.label.ed === ed && !wrap.contains(document.activeElement)) commitLabel(); }, 120); });
    };
    const commitLabel = (keepOpen) => {
      const Lb = ctl.label; if (!Lb) return; ctl.label = null;
      const s = Lb.s; if (s.t === 'tbl') { Ink.tblFix(s); const [ci, cj] = s._cell || [0, 0]; s.cells[ci][cj] = Lb.ed.value.trim(); if (!keepOpen) { ctl.sel = new Set([s]); ctl.cs = { s, a: [ci, cj], b: [ci, cj] }; } } else s.txt = Lb.ed.value.trim(); delete s._editing; Lb.wrap.remove();
      if (keepOpen === true) return;
      const ink = I(); if (s.t === 'text' && !s.txt) { ink.shapes = ink.shapes.filter(x => x !== s); ctl.sel.delete(s); }
      ctl.repaint(); ctl.save('text in drawing', Lb.before);
    };
    ctl.commitLabel = commitLabel; ctl.editLabel = editLabel;
    const armHold = () => { clearTimeout(act.hold); act.hold = setTimeout(() => { if (!act || act.k !== 'stroke' || act.snap) return; const r = Ink.recognize(act.s.p); if (!r) return; act.snap = Object.assign(Ink.newShape(r.t, 0, 0), r, { c: act.s.c, sw: Math.max(2, act.s.w) }); ctl.temp = act.snap; ctl.repaint(); }, 800); };
    const snapOn = () => mode !== 'page' || Ink.snapPages;
    box.addEventListener('pointerdown', e => {
      if (Ink.palm(e)) { e.preventDefault(); return; } // the hand resting on the screen while you write
      if (box._pinch && e.pointerType === 'touch') return;
      if (e.target.closest('.dlabel-wrap,.inkfloat')) return;
      if (ctl.label) commitLabel();
      if (e.pointerType === 'pen') { Ink.notePen(); if (act && act.pt === 'touch') ctl.cancel(); } // the pen takes over from a hand that landed first
      if (Ink.penOnly && e.pointerType === 'touch') { act = { k: 'pan', x: e.clientX, y: e.clientY }; return; } // stylus only: a finger scrolls, never draws
      if (e.button === 2 && e.pointerType === 'touch') return;
      e.preventDefault(); box.focus({ preventScroll: true });
      try { box.setPointerCapture(e.pointerId); } catch (er) {}
      Ink.active = ctl; state.inkActive = true;
      const q = P(e), ink = I(), k = box._k || 1;
      const txtShape = (x, y) => { const s = Ink.newShape('text', x, y); if (/^scratch-/.test(id) && 22 * k < 16) s.fs = Math.min(80, Math.round(16 / k)); return s; }; // scratch paper: new text is 16px on screen at the current zoom, not 22 board units (~7px)
      // pen barrel button (Surface Pen etc. reports it as the right button) or right-drag = lasso, whatever tool is active
      const barrel = e.button === 2 || ((e.buttons & 2) && !(e.buttons & 32));
      let tool = (e.buttons & 32) || e.button === 5 ? 'erase' : barrel ? 'lasso' : Ink.tool;
      if (!barrel && ctl._tmpSel && ctl.sel.size && tool !== 'erase' && !['select', 'lasso'].includes(tool)) {
        // after a barrel-button lasso, the pen tip moves / resizes the selection; touching elsewhere goes back to writing
        const gb = Ink.groupBox(ctl, ink) || (ctl.sel.size === 1 ? (() => { const bb = Ink.bboxOf([...ctl.sel][0], ink); return { x: bb.x - 6 / k, y: bb.y - 6 / k, w: bb.w + 12 / k, h: bb.h + 12 / k }; })() : null);
        const onH = gb && Ink.groupHandles(gb).some(p => Math.abs(p[0] - q[0]) < 10 / k && Math.abs(p[1] - q[1]) < 10 / k);
        if (gb && (onH || (q[0] >= gb.x && q[0] <= gb.x + gb.w && q[1] >= gb.y && q[1] <= gb.y + gb.h)) || handleAt(q)) tool = 'lasso';
        else { ctl.sel.clear(); ctl._tmpSel = false; ctl.repaint(); Ink.syncBars(); }
      }
      const t = performance.now(); const dbl = t - lastTap.t < 400 && Math.hypot(q[0] - lastTap.x, q[1] - lastTap.y) < 16 / k; lastTap = { t, x: q[0], y: q[1] };
      if (dbl && tool !== 'erase' && (tool === 'pen' || tool === 'hl')) {
        const h = Ink.hit(ink, q[0], q[1], 8 / k, true);
        if (h || e.pointerType === 'mouse') {
          if (lastDot && t - lastDot.t < 600) { ink.strokes = ink.strokes.filter(x => x !== lastDot.s); lastDot = null; }
          act = null; state.inkActive = false;
          if (h) editLabel(Ink.aimCell(h.s, q)); else { const before = begin(); const sh = add(txtShape(q[0] - 6, q[1] - 16)); editLabel(sh, before); }
          return;
        }
      }
      if (dbl && !['pen', 'hl', 'erase'].includes(tool)) { act = null; state.inkActive = false; const h = Ink.hit(ink, q[0], q[1], 6 / k, true); if (h) editLabel(Ink.aimCell(h.s, q)); else { const before = begin(); const s = add(txtShape(q[0] - 6, q[1] - 16)); editLabel(s, before); } return; }
      if (tool === 'cbox') { act = { k: 'cbox', x0: q[0], y0: q[1] }; ctl.marquee = [q[0], q[1], q[0], q[1]]; ctl.repaint(); return; }
      if (tool === 'erase') { act = { k: 'erase', before: ink.shapes.length ? begin() : null, rm: [], last: q }; if (Ink.tool !== 'erase') { box.style.cursor = INK_CUR.css('erase', k, true); box._curKey = ''; } const n0 = act.rm.length; if (Ink.erase(ink, q, 9 / k, act.rm)) { if (!Ink.cacheDirty(box, ink, act.rm.slice(n0).map(x => x[1]), -(act.rm.length - n0))) ctl.repaint(); else ctl.repaintSoon(); } return; }
      if (tool === 'pen' || tool === 'hl') { if (tool === 'pen' && e.pointerType === 'pen') presenter(); act = { k: 'stroke', pid: e.pointerId, before: null, s: { t: tool, c: tool === 'hl' ? Ink.hlColor : Ink.color, w: tool === 'hl' ? HL_W[Ink.size] || 18 : Ink.size, q: 4, p: [q[0], q[1], q[2]] } }; if (tool === 'pen' && snapOn()) armHold(); return; }
      if (tool === 'text') { const before = begin(); const s = add(txtShape(q[0], q[1] - 16)); Ink.setTool('select'); act = null; state.inkActive = false; editLabel(s, before); return; }
      if (SHAPE_TOOLS.has(tool)) { const s = Ink.newShape(tool, q[0], q[1]); if (LINEY.has(s.t)) { const hb = Ink.boxAt(ink, q[0], q[1], null, 12); if (hb) Ink.bindEnd(s, 1, hb, q[0], q[1]); } act = { k: 'shape', before: begin(), s, x0: q[0], y0: q[1], pt: e.pointerType }; ctl.temp = s; ctl.repaint(); return; }
      // select / lasso: corner of a group box → scale; inside the selection → move it
      const gb = Ink.groupBox(ctl, ink);
      if (gb) { const ci = Ink.groupHandles(gb).findIndex(p => Math.abs(p[0] - q[0]) < 10 / k && Math.abs(p[1] - q[1]) < 10 / k);
        if (ci >= 0) { const opp = Ink.groupHandles(gb)[(ci + 2) % 4]; const cor = Ink.groupHandles(gb)[ci]; const items = [...ctl.sel]; act = { k: 'scale', before: begin(), items, g: items.map(geom), opp, cor, fs: items.map(x => x.fs) }; ctl.hide = new Set(items.filter(x => !x.id)); return; }
        if (inBox(q, gb, 2 / k) && !e.shiftKey) { const items = [...ctl.sel]; const map = Ink.shapeMap(ink); const ids = new Set(items.filter(x => x.id).map(x => x.id)); for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); } act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false }; ctl.hide = new Set(items.filter(x => !x.id)); ctl.repaint(); return; } }
      if (tool === 'lasso') { const hd0 = handleAt(q); if (hd0) { const it = hd0.it; act = { k: 'resize', before: begin(), it, i: hd0.i, g: geom(it), q0: q }; return; } { const hh = Ink.hit(ink, q[0], q[1], 6 / k); const hit0 = hh && (hh.s || hh.st); if (hit0 && ctl.sel.has(hit0) && !barrel) { const items = [...ctl.sel]; { const map = Ink.shapeMap(ink); const ids = new Set(items.filter(x => x.id).map(x => x.id)); for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); } } act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false }; ctl.hide = new Set(items.filter(x => !x.id)); ctl.repaint(); return; } } if (!e.shiftKey) ctl.sel.clear(); act = { k: 'lasso', barrel }; ctl.lasso = [q[0], q[1]]; ctl.repaint(); Ink.syncBars(); return; }
      // select tool
      const hd = handleAt(q);
      if (hd) { const it = hd.it; act = { k: 'resize', before: begin(), it, i: hd.i, g: geom(it), q0: q }; if (LINEY.has(it.t) && hd.i < 2) { const map = Ink.shapeMap(ink); Ink.unbind(it, hd.i + 1, map); } return; }
      { const one = ctl.sel.size === 1 ? [...ctl.sel][0] : null;
        if (one && one.t === 'tbl' && Ink.inTblInside(one, q, k)) { const c = Ink.cellAt(one, q[0], q[1]); const cs = Ink.cellSel(ctl);
          if (e.shiftKey && cs) cs.b = c; else ctl.cs = { s: one, a: c, b: c }; act = { k: 'cells' }; ctl.repaint(); Ink.syncBars(); return; } }
      const h = Ink.hit(ink, q[0], q[1], 6 / k);
      if (h) {
        const it = h.s || h.st; if (!ctl.sel.has(it) || it.t !== 'tbl') ctl.cs = null;
        if (e.shiftKey) { if (ctl.sel.has(it)) ctl.sel.delete(it); else ctl.sel.add(it); } else if (!ctl.sel.has(it)) ctl.sel = new Set([it]);
        const map = Ink.shapeMap(ink); const ids = new Set([...ctl.sel].filter(x => x.id).map(x => x.id));
        const items = [...ctl.sel]; for (const s of items) if (s.id && LINEY.has(s.t)) { if (s.a1 && !ids.has(s.a1)) Ink.unbind(s, 1, map); if (s.a2 && !ids.has(s.a2)) Ink.unbind(s, 2, map); }
        act = { k: 'move', before: begin(), x0: q[0], y0: q[1], items, g: items.map(geom), moved: false, cell: it.t === 'tbl' && items.length === 1 && Ink.inTblInside(it, q, k) ? Ink.cellAt(it, q[0], q[1]) : null }; ctl.hide = new Set(items.filter(x => !x.id));
        ctl.repaint(); Ink.syncBars(); return;
      }
      if (!e.shiftKey) { ctl.sel.clear(); ctl.cs = null; }
      act = { k: 'marquee', x0: q[0], y0: q[1] }; ctl.marquee = [q[0], q[1], q[0], q[1]]; ctl.repaint(); Ink.syncBars();
    });
    box.addEventListener('pointerdown', e => { if (act && act.pid == null) act.pid = e.pointerId; if (act && !act.pt) act.pt = e.pointerType; });
    box.addEventListener('pointermove', e => {
      if (!act || (act.pid != null && e.pointerId !== act.pid)) return;
      if (act.k === 'pan') { if (e.pointerType === 'touch') { const sc = box.closest('.scrpad') || (mode === 'page' && typeof inkScroller === 'function' ? inkScroller() : $('scroll')); sc.scrollBy(act.x - e.clientX, act.y - e.clientY); act.x = e.clientX; act.y = e.clientY; } return; }
      if (act.k === 'stroke' && !act.snap) { const far = act.raw ? act.far : strokeMove(e); act.far = false; if (!act.raw) tipFill(e); delegate(e); if (far && act.s.t === 'pen' && snapOn()) armHold(); return; }
      const q = P(e); const ink = I(); const k = box._k || 1;
      if (act.k === 'erase') { // a fast swipe: every coalesced position, and the path between them in half-eraser steps, so no stroke is skipped
        const n0 = act.rm.length, r = 9 / k; const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : null; let hit = false;
        for (const ev of (evs && evs.length ? evs : [e])) { const q2 = ev === e ? q : P(ev); const l = act.last || q2; const n = Math.max(1, Math.min(200, Math.ceil(Math.hypot(q2[0] - l[0], q2[1] - l[1]) / (r / 2))));
          for (let j = 1; j <= n; j++) if (Ink.erase(ink, [l[0] + (q2[0] - l[0]) * j / n, l[1] + (q2[1] - l[1]) * j / n], r, act.rm)) hit = true; act.last = q2; }
        if (hit) { Ink.cacheDirty(box, ink, act.rm.slice(n0).map(x => x[1]), -(act.rm.length - n0)); ctl.repaintSoon(); } return; }
      if (act.k === 'stroke') { if (act.snap.t === 'line') { act.snap.x2 = q[0]; act.snap.y2 = q[1]; ctl.repaintSoon(); } return; }
      if (act.k === 'shape') {
        const s = act.s;
        if (BOXY.has(s.t)) { let w = q[0] - act.x0, h = q[1] - act.y0; if (e.shiftKey) { const m = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * m; h = Math.sign(h || 1) * m; } s.x = Math.min(act.x0, act.x0 + w); s.y = Math.min(act.y0, act.y0 + h); s.w = Math.abs(w); s.h = Math.abs(h); }
        else { s.x2 = q[0]; s.y2 = q[1]; if (e.shiftKey) { const ang = Math.round(Math.atan2(q[1] - act.y0, q[0] - act.x0) / (Math.PI / 4)) * Math.PI / 4; const L = Math.hypot(q[0] - act.x0, q[1] - act.y0); s.x2 = act.x0 + L * Math.cos(ang); s.y2 = act.y0 + L * Math.sin(ang); } }
        ctl.repaintSoon(); return;
      }
      if (act.k === 'cells') { const cs = Ink.cellSel(ctl); if (cs) { const c = Ink.cellAt(cs.s, q[0], q[1]); if (c[0] !== cs.b[0] || c[1] !== cs.b[1]) { cs.b = c; ctl.repaintSoon(); } } return; }
      if (act.k === 'move') { const dx = q[0] - act.x0, dy = q[1] - act.y0; if (Math.abs(dx) + Math.abs(dy) > 1) act.moved = true; act.items.forEach((it, i) => moveTo(it, act.g[i], dx, dy, false)); ctl.repaintSoon(); return; }
      if (act.k === 'resize') {
        const it = act.it, g = act.g;
        if (BOXY.has(it.t)) {
          if (it.t === 'text') { it.w = Math.max(60, q[0] - g.x); }
          else { const opp = [[g.x + g.w, g.y + g.h], [g.x, g.y + g.h], [g.x, g.y], [g.x + g.w, g.y]][act.i]; it.x = Math.min(opp[0], q[0]); it.y = Math.min(opp[1], q[1]); it.w = Math.max(8, Math.abs(q[0] - opp[0])); it.h = Math.max(8, Math.abs(q[1] - opp[1])); }
        } else if (act.i === 2) { if (it.style !== 'elbow') { if (act.b0 == null) act.b0 = it.bend || 0; it.style = 'curve'; const g2 = Ink.lineGeo(Object.assign({}, it, { bend: 0 }), Ink.shapeMap(ink)); const pj = (pt) => (pt[0] - g2.m[0]) * g2.n[0] + (pt[1] - g2.m[1]) * g2.n[1]; it.bend = act.b0 + pj(q) - pj(act.q0 || q); if (Math.abs(it.bend) < 4) { delete it.style; delete it.bend; } } }
        else { if (act.i === 0) { it.x1 = q[0]; it.y1 = q[1]; } else { it.x2 = q[0]; it.y2 = q[1]; } }
        ctl.repaintSoon(); return;
      }
      if (act.k === 'marquee' || act.k === 'cbox') { ctl.marquee[2] = q[0]; ctl.marquee[3] = q[1]; ctl.repaintSoon(); if (act.k === 'cbox' && mode === 'page' && typeof inkRegionLive === 'function') inkRegionLive(ctl, e); }
      if (act.k === 'lasso') { const L = ctl.lasso; if (Math.hypot(q[0] - L[L.length - 2], q[1] - L[L.length - 1]) > 2 / k) { L.push(q[0], q[1]); ctl.repaintSoon(); } }
      if (act.k === 'scale') { const { opp, cor } = act; let sx = (q[0] - opp[0]) / ((cor[0] - opp[0]) || 1), sy = (q[1] - opp[1]) / ((cor[1] - opp[1]) || 1); if (!e.shiftKey) { const s0 = Math.max(0.05, (sx + sy) / 2); sx = sy = s0; } sx = Math.max(0.05, sx); sy = Math.max(0.05, sy); act.sx = sx; act.sy = sy; act.items.forEach((it, i) => { scaleTo(it, act.g[i], opp[0], opp[1], sx, sy, false); if (it.id && act.fs[i] != null) it.fs = Math.max(8, Math.min(80, act.fs[i] * Math.sqrt(sx * sy))); else if (it.id && it.txt && sx === sy) it.fs = Math.max(8, Math.min(80, (it.t === 'tbl' ? 20 : 22) * sx)); }); ctl.repaintSoon(); }
    });
    const end = (e) => {
      if (e && act && act.pid != null && e.pointerId !== act.pid) return;
      const a = act; act = null; state.inkActive = false; liveClear(); if (!a) return;
      if (a.k === 'erase' && Ink.tool !== 'erase') { box._curKey = ''; INK_CUR.apply(box); }
      if (a.k === 'pan') return;
      clearTimeout(a.hold);
      const ink = I();
      if (a.k === 'erase') { if (a.before) ctl.save('erase', a.before); else if (a.rm.length) { ctl.save(); recordInk('erase', id, { rm: a.rm }); } ctl.repaint(); return; }
      if (a.k === 'stroke') {
        if (a.snap) { const s = a.snap; if (s.t === 'line') { const hb1 = Ink.boxAt(ink, s.x1, s.y1, null, 12), hb2 = Ink.boxAt(ink, s.x2, s.y2, null, 12); if (hb1 && hb2 && hb1 !== hb2) { s.t = 'arrow'; Ink.bindEnd(s, 1, hb1, s.x1, s.y1); Ink.bindEnd(s, 2, hb2, s.x2, s.y2); } } const bf = a.before || begin(); add(s); ctl.temp = null; ctl.repaint(); ctl.save('draw shape', bf); toast({ rect: 'Snapped to a box', ellipse: 'Snapped to an ellipse', line: s.t === 'arrow' ? 'Snapped to an arrow between the shapes' : 'Snapped to a straight line' }[s.t] || 'Snapped', 'Undo', undo); return; }
        const s = a.s; const p = smoothPts(s.p); delete s.p; setPts(s, p); const at = ink.strokes.length; ink.strokes.push(s); Ink.cacheAppend(box, ink, s); ctl.repaintRect(Ink.bboxOf(s, ink)); ctl.save(); recordInk('draw', id, { add: [s], at });
        if (p.length <= 6) lastDot = { s, t: performance.now() };
        if (mode === 'page' && ctl.onStroke) ctl.onStroke(Ink.bboxOf(s, ink));
        return;
      }
      if (a.k === 'shape') {
        const s = a.s; ctl.temp = null;
        if (BOXY.has(s.t) && s.w < 8 && s.h < 8) { const dw = s.t === 'tbl' ? [420, 150] : (SHP[s.t] && SHP[s.t][3]) || [160, 80]; s.x = a.x0 - dw[0] / 2; s.y = a.y0 - dw[1] / 2; s.w = dw[0]; s.h = dw[1]; if (s.t === 'tbl') { const W = I().w || 1000, H = I().h || 1e9; s.w = Math.min(s.w, W - 20); s.x = Math.max(10, Math.min(a.x0, W - s.w - 10)); s.y = Math.max(10, Math.min(a.y0, H - s.h - 10)); } }
        if (LINEY.has(s.t) && Math.hypot(s.x2 - s.x1, s.y2 - s.y1) < 8) { s.x2 = s.x1 + 160; s.y2 = s.y1; }
        if (LINEY.has(s.t)) { const hb = Ink.boxAt(ink, s.x2, s.y2, null, 12); if (hb && hb.id !== s.a1) Ink.bindEnd(s, 2, hb, s.x2, s.y2); if (s.style === 'curve' && !s.bend) s.bend = -0.22 * Math.hypot(s.x2 - s.x1, s.y2 - s.y1); }
        // with a stylus you go straight back to writing (the new shape stays selected: drag it to move, write elsewhere to deselect); a mouse switches to Select
        add(s); ctl.sel = new Set([s]); if (a.pt === 'pen') { ctl._tmpSel = true; Ink.setTool(Ink.lastInk || 'pen'); } else Ink.setTool('select'); ctl.repaint(); ctl.save('add shape', a.before); Ink.syncBars(); return;
      }
      if (a.k === 'cells') { Ink.syncBars(); return; }
      if (a.k === 'move') { ctl.hide = null; if (!a.moved && a.cell) ctl.cs = { s: a.items[0], a: a.cell, b: a.cell }; const q = e ? P(e) : [a.x0, a.y0]; if (a.moved) a.items.forEach((it, i) => moveTo(it, a.g[i], q[0] - a.x0, q[1] - a.y0, true)); ctl.repaint(); if (a.moved) ctl.save('move', a.before); return; }
      if (a.k === 'scale') { ctl.hide = null; if (a.sx) a.items.forEach((it, i) => scaleTo(it, a.g[i], a.opp[0], a.opp[1], a.sx, a.sy, true)); ctl.repaint(); if (a.sx) ctl.save('resize', a.before); return; }
      if (a.k === 'lasso') { ctl._tmpSel = !!a.barrel || (ctl._tmpSel && !['select', 'lasso'].includes(Ink.tool));
        const L = ctl.lasso || []; ctl.lasso = null;
        if (L.length >= 8) for (const it of [...ink.shapes, ...ink.strokes]) {
          if (it.id) { const b = Ink.bboxOf(it, ink); if (inPoly(b.x + b.w / 2, b.y + b.h / 2, L)) ctl.sel.add(it); continue; }
          const p = sPts(it); const n = p.length / 3; const step = Math.max(1, Math.floor(n / 40)); let tot = 0, hit = 0; for (let i = 0; i < n; i += step) { tot++; if (inPoly(p[i * 3], p[i * 3 + 1], L)) hit++; } if (tot && hit / tot >= 0.6) ctl.sel.add(it);
        }
        ctl.repaint(); Ink.syncBars(); return;
      }
      if (a.k === 'resize') { const it = a.it; if (LINEY.has(it.t)) { const end1 = Ink.boxAt(ink, it.x1, it.y1, it, 12), end2 = Ink.boxAt(ink, it.x2, it.y2, it, 12); if (a.i === 0 && end1 && end1.id !== it.a2) Ink.bindEnd(it, 1, end1, it.x1, it.y1); if (a.i === 1 && end2 && end2.id !== it.a1) Ink.bindEnd(it, 2, end2, it.x2, it.y2); } ctl.repaint(); ctl.save('resize', a.before); return; }
      if (a.k === 'cbox') {
        const m = ctl.marquee; ctl.marquee = null; ctl.repaint(); if (typeof inkRegionLive === 'function') inkRegionLive(null);
        // on handwritten pages the box may run on over the next page(s): it is split per page, the first page holds the comment
        const parts = mode === 'page' && typeof inkRegionParts === 'function' ? inkRegionParts(ctl, m, e) : null;
        if (parts && parts.length) { const r0 = parts[0].region; if (r0.w >= 8 && (parts.length > 1 || r0.h >= 8) && typeof onInkRegion === 'function') onInkRegion(parts[0].b, r0, parts.slice(1)); return; }
        const r = { x: Math.round(Math.min(m[0], m[2])), y: Math.round(Math.min(m[1], m[3])), w: Math.round(Math.abs(m[2] - m[0])), h: Math.round(Math.abs(m[3] - m[1])) };
        if (r.w >= 8 && r.h >= 8 && typeof onInkRegion === 'function') onInkRegion(ctl.id, r);
        return;
      }
      if (a.k === 'marquee') {
        const m = ctl.marquee; ctl.marquee = null; const x0 = Math.min(m[0], m[2]), x1 = Math.max(m[0], m[2]), y0 = Math.min(m[1], m[3]), y1 = Math.max(m[1], m[3]);
        if (x1 - x0 > 3 || y1 - y0 > 3) for (const it of [...ink.shapes, ...ink.strokes]) { const b = Ink.bboxOf(it, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; const inside = it.id ? (b.x >= x0 && b.x + b.w <= x1 && b.y >= y0 && b.y + b.h <= y1) : (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1); if (inside) ctl.sel.add(it); }
        ctl.repaint(); Ink.syncBars();
      }
    };
    box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
    box.addEventListener('lostpointercapture', e => { if (act && act.k !== 'pan' && (act.pid == null || e.pointerId === act.pid)) end(null); });
    box.addEventListener('paste', e => { const cs = Ink.cellSel(ctl); if (!cs || e.target !== box) return; const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || Ink.cellClip || ''; if (!t) return;
      e.preventDefault(); e.stopPropagation(); const rows = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(r => r.split('\t')); const T = cs.s; const before = begin(); const one = rows.length === 1 && rows[0].length === 1;
      if (one) { for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = rows[0][0].trim(); } // one value into every selected cell
      else { while (T.rows < cs.r0 + rows.length) { T.cells.push(Array(T.cols).fill('')); T.h += T.h / T.rows; T.rows++; } const nc = Math.max(...rows.map(r => r.length)); while (T.cols < cs.c0 + nc) { T.cells.forEach(r => r.push('')); T.w += T.w / T.cols; T.cols++; }
        rows.forEach((r, i) => r.forEach((v, j) => { T.cells[cs.r0 + i][cs.c0 + j] = v.trim(); })); cs.a = [cs.r0, cs.c0]; cs.b = [cs.r0 + rows.length - 1, cs.c0 + nc - 1]; }
      ctl.repaint(); ctl.save('paste cells', before); });
    box.addEventListener('contextmenu', e => { if (e.target.closest('.dlabel-wrap')) return; e.preventDefault(); e.stopPropagation(); });
    box.addEventListener('keydown', e => {
      if (e.target !== box) return;
      const mod = e.metaKey || e.ctrlKey; const k = e.key.toLowerCase(); const ink = I();
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      const cs = Ink.cellSel(ctl);
      if (cs) { const T = cs.s;
        if (e.key === 'Delete' || e.key === 'Backspace') { stop(); const before = begin(); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = ''; ctl.repaint(); ctl.save('clear cells', before); return; }
        if (e.key === 'Escape') { stop(); ctl.cs = null; ctl.repaint(); Ink.syncBars(); return; }
        if (e.key === 'Enter' || e.key === 'F2') { stop(); T._cell = cs.a.slice(); editLabel(T); return; }
        if (e.key.startsWith('Arrow') && !mod) { stop(); const d = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key]; const from = e.shiftKey ? cs.b : cs.a; const c = [from[0] + d[0], from[1] + d[1]];
          if (e.shiftKey) cs.b = c; else { cs.a = c; cs.b = c.slice(); } Ink.cellSel(ctl); ctl.repaint(); return; }
        if (e.key === 'Tab') { stop(); let [i, j] = cs.a; j += e.shiftKey ? -1 : 1; if (j >= T.cols) { j = 0; i = Math.min(T.rows - 1, i + 1); } if (j < 0) { j = T.cols - 1; i = Math.max(0, i - 1); } cs.a = [i, j]; cs.b = [i, j]; ctl.repaint(); return; }
        if (mod && (k === 'c' || k === 'x')) { stop(); const t = Ink.cellsTsv(cs); try { navigator.clipboard.writeText(t); } catch (x) {} Ink.cellClip = t; if (k === 'x') { const before = begin(); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) T.cells[i][j] = ''; ctl.repaint(); ctl.save('cut cells', before); } toast(k === 'x' ? 'Cut' : 'Copied'); return; }
        if (mod && k === 'v') return; // the paste event fills the cells
        if (!mod && !e.altKey && e.key.length === 1) { stop(); const before = begin(); T._cell = cs.a.slice(); T.cells[cs.a[0]][cs.a[1]] = ''; editLabel(T, before, e.key); return; } // typing replaces the cell, like a spreadsheet
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && ctl.sel.size) { stop(); Ink.delSel(ctl); return; }
      if (e.key === 'Escape') { stop(); if (ctl.sel.size) { ctl.sel.clear(); ctl.repaint(); Ink.syncBars(); } else if (mode === 'block') stopEdit(true); else if (mode === 'page' && typeof PZ !== 'undefined' && PZ.full) PZ.setFull(false); return; }
      if (mod && k === 'a') { stop(); ctl.sel = new Set([...ink.shapes, ...ink.strokes]); ctl.repaint(); Ink.syncBars(); return; }
      if (mod && k === 'd' && ctl.sel.size) { stop(); Ink.dupSel(ctl); return; }
      if (mod && (k === 'c' || k === 'x') && ctl.sel.size) { stop(); Ink.copySel(ctl, k === 'x'); return; }
      if (mod && k === 'v' && Ink.clip) { stop(); Ink.paste(ctl); return; }
      const scr = typeof Scratch !== 'undefined' && Scratch.b && Scratch.b.id === id; // the scratch paper has its own undo history
      if (mod && k === 'z') { stop(); if (scr) Scratch.undo(e.shiftKey ? 1 : -1); else if (e.shiftKey) redo(); else undo(); return; }
      if (mod && k === 'y') { stop(); if (scr) Scratch.undo(1); else redo(); return; }
      if (e.key === 'Enter' && ctl.sel.size === 1) { const it = [...ctl.sel][0]; if (it.id) { stop(); editLabel(it); } return; }
      if (e.key.startsWith('Arrow') && ctl.sel.size) { stop(); const d = e.shiftKey ? 10 : 2; const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0; const before = begin(); for (const it of ctl.sel) moveTo(it, geom(it), dx, dy, true); ctl.repaint(); ctl.save('nudge', before); return; }
      if (ctl.label && !mod && e.key.length === 1) { stop(); ctl.label.ed.focus(); RT.insert(ctl.label.ed, e.key); return; }
      if (!mod && !e.altKey && e.key.length === 1 && ctl.sel.size === 1) { const it = [...ctl.sel][0]; if (it.id && !(shpGeo(it) || {}).notext) { stop(); editLabel(it, null, e.key); return; } }
      if (!mod && !e.altKey && INK_KEYS[k]) { stop(); Ink.setTool(INK_KEYS[k]); return; }
    });
    return ctl;
  },
  delSel(ctl) {
    const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b); const before = snap([ctl.id]); const map = Ink.shapeMap(ink);
    ink.strokes = ink.strokes.filter(s => !ctl.sel.has(s)); const gone = new Set([...ctl.sel].filter(x => x.id).map(x => x.id));
    ink.shapes = ink.shapes.filter(s => !ctl.sel.has(s)); for (const s of ink.shapes) { if (gone.has(s.a1)) Ink.unbind(s, 1, map); if (gone.has(s.a2)) Ink.unbind(s, 2, map); }
    ctl.sel.clear(); ctl.repaint(); ctl.save('delete', before); Ink.syncBars();
  },
  dupSel(ctl) {
    const b = inkB(ctl.id); if (!b) return; const ink = Ink.data(b); const before = snap([ctl.id]); const idmap = {}; const out = [];
    for (const it of ctl.sel) { const c = JSON.parse(JSON.stringify(it, (k, v) => k.startsWith('_') ? undefined : v)); if (c.id) { idmap[c.id] = c.id = uid('s'); } out.push(c); }
    for (const c of out) { if (c.id) { if (BOXY.has(c.t)) { c.x += 24; c.y += 24; } else { if (c.a1) c.a1 = idmap[c.a1]; else { c.x1 += 24; c.y1 += 24; } if (c.a2) c.a2 = idmap[c.a2]; else { c.x2 += 24; c.y2 += 24; } if (!c.a1) { delete c.a1; delete c.f1; } if (!c.a2) { delete c.a2; delete c.f2; } } ink.shapes.push(c); } else { setPts(c, sPts(c).map((v, i) => i % 3 === 2 ? v : v + 24)); ink.strokes.push(c); } }
    ctl.sel = new Set(out); ctl.repaint(); ctl.save('duplicate', before);
  },
  // toolbar clicks (block toolbar or the handwritten-notes toolbar)
  onBar(e, bar, ctlFor) {
    const hc = e.target.closest('[data-hc]');
    if (hc) { Ink.hlColor = hc.dataset.hc; lsSet('nb.hlColor', Ink.hlColor); const ctl0 = ctlFor(); if (ctl0 && ctl0.sel.size) { const before = snap([ctl0.id]); for (const it of ctl0.sel) if (!it.id) { it.t = 'hl'; it.c = Ink.hlColor; it.w = Math.max(it.w || 0, 10); delete it._bb; } ctl0.repaint(); ctl0.save('colour', before); } else Ink.setTool('hl'); Ink.syncBars(); return; }
    const t = e.target.closest('[data-it]'), c = e.target.closest('[data-ic]'), s = e.target.closest('[data-is]'), a = e.target.closest('[data-ia]');
    if (t) document.querySelectorAll('.pop.shpgrid, .menu').forEach(p => p.remove()); // choosing a tool closes the shapes / lines dropdown
    const ctl = ctlFor(); const withSel = ctl && ctl.sel.size ? ctl : null;
    if (t) { Ink.setTool(t.dataset.it); if (ctl && !['select', 'lasso'].includes(t.dataset.it) && ctl.sel.size) { ctl.sel.clear(); ctl.repaint(); } }
    if (c) { Ink.color = c.dataset.ic; lsSet('nb.inkColor', Ink.color); if (withSel) { const before = snap([ctl.id]); for (const it of ctl.sel) { it.c = Ink.color; if (it.t === 'hl') { it.t = 'pen'; it.w = Ink.size; delete it._bb; } } ctl.repaint(); ctl.save('color', before); } else if (Ink.tool === 'erase' || Ink.tool === 'select') Ink.setTool('pen'); }
    if (s) { Ink.size = +s.dataset.is; lsSet('nb.inkSize', Ink.size); if (withSel) { const before = snap([ctl.id]); for (const it of ctl.sel) { if (it.id) it.sw = Ink.sw(); else { it.w = it.t === 'hl' ? HL_W[Ink.size] || 18 : Ink.size; delete it._bb; } } ctl.repaint(); ctl.save('thickness', before); } }
    if (a) {
      const k = a.dataset.ia;
      if (k === 'fill') { if (withSel) { const before = snap([ctl.id]); const on = ![...ctl.sel].some(x => x.fill); for (const it of ctl.sel) if (it.id && BOXY.has(it.t) && it.t !== 'text') { if (on) it.fill = 1; else delete it.fill; } ctl.repaint(); ctl.save('fill', before); } else { Ink.fill = !Ink.fill; lsSet('nb.inkFill', Ink.fill ? '1' : '0'); } }
      if (k === 'penonly') { Ink.penOnly = a.checked; lsSet('nb.penOnly', a.checked ? '1' : '0'); Ink.syncBars(); return; }
      if (k === 'finger') { Ink.penOnly = !Ink.penOnly; lsSet('nb.penOnly', Ink.penOnly ? '1' : '0'); Ink.syncBars(); toast(Ink.penOnly ? 'A finger scrolls — draw with the stylus' : 'Your finger draws now'); return; }
      if (k === 'snap') { Ink.snapPages = a.checked; lsSet('nb.inkSnap', a.checked ? '1' : '0'); return; }
      if (k === 'shapes') { Ink.shapePicker(a); return; }
      if (k === 'look') { Ink.lookPop(a, bar, ctlFor); return; }
      if (k === 'setup' && ctl) { openMenu(a, Ink.setupItems(Ink.data(inkB(ctl.id)), v => { change('background', [ctl.id], () => { Ink.data(inkB(ctl.id)).bg = v; }); lsSet('nb.inkbg', v); ctl.repaint(); ctl.save(); })); return; }
      if (withSel && (k === 'fsm' || k === 'fsp')) { const before = snap([ctl.id]); for (const it of ctl.sel) if (it.id) it.fs = Math.max(10, Math.min(60, (it.fs || 22) + (k === 'fsp' ? 3 : -3))); ctl.repaint(); ctl.save('text size', before); }
      if (withSel && k === 'style') { const before = snap([ctl.id]); for (const it of ctl.sel) if (it.id && LINEY.has(it.t)) { if (!it.style) { it.style = 'curve'; const L = Math.hypot((it.x2 || 0) - (it.x1 || 0), (it.y2 || 0) - (it.y1 || 0)); it.bend = it.bend || -Math.max(30, 0.22 * L); } else if (it.style === 'curve') it.style = 'elbow'; else { delete it.style; delete it.bend; } } ctl.repaint(); ctl.save('line style', before); }
      if (withSel && k === 'del') Ink.delSel(ctl);
      if (withSel && (k === 'copy' || k === 'cut') && Ink.cellSel(ctl)) { const cs = Ink.cellSel(ctl); const t = Ink.cellsTsv(cs); try { navigator.clipboard.writeText(t); } catch (x) {} Ink.cellClip = t; if (k === 'cut') { const before = snap([ctl.id]); for (let i = cs.r0; i <= cs.r1; i++) for (let j = cs.c0; j <= cs.c1; j++) cs.s.cells[i][j] = ''; ctl.repaint(); ctl.save('cut cells', before); } toast(k === 'cut' ? 'Cut' : 'Copied'); ctl.box.focus({ preventScroll: true }); }
      else if (withSel && (k === 'copy' || k === 'cut')) Ink.copySel(ctl, k === 'cut');
      if (withSel && k === 'dup') Ink.dupSel(ctl);
      if (k === 'paste') { const tc = Ink.active && document.body.contains(Ink.active.box) ? Ink.active : ctl; if (tc) Ink.paste(tc); return; }
      if (withSel && /^t(row|col)[+-]$|^thead$/.test(k)) {
        const it = [...ctl.sel][0]; if (it && it.t === 'tbl') { const before = snap([ctl.id]); Ink.tblFix(it);
          const cs = Ink.cellSel(ctl);
          if (cs && k === 'trow+') { it.cells.splice(cs.r1 + 1, 0, Array(it.cols).fill('')); it.h += it.h / it.rows; it.rows++; }
          else if (cs && k === 'tcol+') { it.cells.forEach(r => r.splice(cs.c1 + 1, 0, '')); const W = (Ink.data(inkB(ctl.id)) || {}).w || 1e9; if (it.x + it.w * (it.cols + 1) / it.cols <= W - 10) it.w += it.w / it.cols; it.cols++; }
          else if (cs && k === 'trow-' && cs.r1 - cs.r0 + 1 < it.rows) { const n = cs.r1 - cs.r0 + 1; it.h -= it.h * n / it.rows; it.rows -= n; it.cells.splice(cs.r0, n); ctl.cs = null; }
          else if (cs && k === 'tcol-' && cs.c1 - cs.c0 + 1 < it.cols) { const n = cs.c1 - cs.c0 + 1; it.w -= it.w * n / it.cols; it.cols -= n; it.cells.forEach(r => r.splice(cs.c0, n)); ctl.cs = null; }
          else if (cs && (k === 'trow-' || k === 'tcol-')) {}
          else if (k === 'trow+') { it.cells.push(Array(it.cols).fill('')); it.h += it.h / it.rows; it.rows++; }
          else if (k === 'tcol+') { it.cells.forEach(r => r.push('')); const W = (Ink.data(inkB(ctl.id)) || {}).w || 1e9; if (it.x + it.w * (it.cols + 1) / it.cols <= W - 10) it.w += it.w / it.cols; it.cols++; }
          else if (k === 'trow-' && it.rows > 1) { it.h -= it.h / it.rows; it.rows--; it.cells.pop(); }
          else if (k === 'tcol-' && it.cols > 1) { it.w -= it.w / it.cols; it.cols--; it.cells.forEach(r => r.pop()); }
          if (k === 'thead') { if (it.head) delete it.head; else it.head = 1; }
          ctl.repaint(); ctl.save('table', before); } }
      if (withSel && (k === 'head' || k === 'dash' || k === 'front')) {
        const before = snap([ctl.id]); const ink = Ink.data(inkB(ctl.id));
        for (const it of ctl.sel) { if (!it.id) continue; if (k === 'head' && LINEY.has(it.t)) { if (it.t === 'line') it.t = 'arrow'; else if (!it.both) it.both = 1; else { it.t = 'line'; delete it.both; } } if (k === 'dash' && LINEY.has(it.t)) { if (it.dash) delete it.dash; else it.dash = 1; } }
        if (k === 'front') { const sel = ink.shapes.filter(x => ctl.sel.has(x)); ink.shapes = ink.shapes.filter(x => !ctl.sel.has(x)).concat(sel); const st = ink.strokes.filter(x => ctl.sel.has(x)); ink.strokes = ink.strokes.filter(x => !ctl.sel.has(x)).concat(st); }
        ctl.repaint(); ctl.save('style', before);
      }
      if (ctl && k === 'taller') { change('more space', [ctl.id], () => { const ink = Ink.data(inkB(ctl.id)); ink.h = (ink.h || 420) + 260; }); ctl.repaint(); ctl.save(); }
      if (ctl && k === 'done') { stopEdit(); return; }
      if (ctl && k === 'ai') { openMenu(a, [...INK_MODES.map(([v, l, h]) => ({ html: '✦ ' + l + (inkMode() === v ? ' ✓' : '') + '<small>' + h + ' · typed notes go below, drawing stays</small>', fn: () => { setInkMode(v); photoAI(ctl.id, 'transcribe'); } })), { html: 'Tidy into a clean diagram<small>adds a neat version below</small>', fn: () => photoAI(ctl.id, 'diagram') }, { html: 'Explain this sketch', fn: () => photoAI(ctl.id, 'explain') }]); return; }
    }
    Ink.syncBars();
  }
};
// ---- OneNote-style pen tip instead of a crosshair: a dot in the pen colour as wide as the line it will draw
// (highlighter: a see-through nib in its colour; eraser: a ring the size of what it rubs out). Stylus never gets a crosshair.
const INK_CUR = {
  svg(w, h, body) { return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '">' + body + '</svg>') + '") ' + Math.floor(w / 2) + ' ' + Math.floor(h / 2); },
  scale(box) { const b = inkB(box.dataset.ink); const ink = b && b.ink; const w = box.clientWidth; return ink && w ? w / VW(ink) : 1; },
  css(tool, k, pen) {
    const f = n => Math.round(n * 10) / 10;
    if (tool === 'pen') { const d = Math.max(2.5, Math.min(28, Ink.size * k * 1.15 + 0.8)); const S = Math.ceil(d + 4) | 1; const m = /^#([0-9a-f]{6})$/i.exec(Ink.color || ''), n = m ? parseInt(m[1], 16) : 0; const light = m && (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255 > 0.45; // a light pen colour gets a dark rim so the tip shows on white paper
      return INK_CUR.svg(S, S, '<circle cx="' + S / 2 + '" cy="' + S / 2 + '" r="' + f(d / 2) + '" fill="' + Ink.color + '" stroke="' + (light ? '#1B2430' : '#fff') + '" stroke-opacity="' + (light ? '.6' : '.75') + '" stroke-width=".8"/>') + ', auto'; }
    if (tool === 'hl') { const L = Math.max(8, Math.min(48, (HL_W[Ink.size] || 18) * k)); const W = Math.max(4, Math.round(L * 0.38)); const S = Math.ceil(L + 4) | 1; return INK_CUR.svg(S, S, '<rect x="' + f((S - W) / 2) + '" y="' + f((S - L) / 2) + '" width="' + W + '" height="' + f(L) + '" rx="1.5" fill="' + Ink.hlColor + '" fill-opacity=".6" stroke="#000" stroke-opacity=".35" stroke-width=".8"/>') + ', auto'; }
    if (tool === 'erase') { return INK_CUR.svg(21, 21, '<circle cx="10.5" cy="10.5" r="9" fill="#fff" fill-opacity=".35" stroke="#fff" stroke-width="2.4"/><circle cx="10.5" cy="10.5" r="9" fill="none" stroke="#3b4350" stroke-width="1.2"/>') + ', auto'; }
    if (tool === 'select' || tool === 'text') return '';
    // shapes, lines, tables, area comments, lasso: the mouse keeps its crosshair; a stylus gets a small ring
    if (pen) return INK_CUR.svg(11, 11, '<circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="#fff" stroke-width="2.2"/><circle cx="5.5" cy="5.5" r="3.4" fill="none" stroke="' + (tool === 'cbox' ? '#7A3E9D' : Ink.color) + '" stroke-width="1.2"/>') + ', auto';
    return '';
  },
  apply(box, pen) {
    if (!box || !box.classList.contains('edit')) return; if (pen != null) box._curPen = pen;
    const k = INK_CUR.scale(box); const key = Ink.tool + '|' + Ink.color + '|' + Ink.hlColor + '|' + Ink.size + '|' + Math.round(k * 50) + '|' + (box._curPen ? 1 : 0);
    if (box._curKey === key) return; box._curKey = key; box.style.cursor = INK_CUR.css(Ink.tool, k, !!box._curPen);
  },
  refresh() { document.querySelectorAll('.drawbox.edit').forEach(b => { b._curKey = ''; INK_CUR.apply(b); }); }
};
{ const sb = Ink.syncBars; Ink.syncBars = function () { sb.apply(this, arguments); try { INK_CUR.refresh(); } catch (e) {} }; }
// palm rejection: know when the pen is down, hovering or just lifted (Ink.palm)
document.addEventListener('pointerdown', e => { if (e.pointerType === 'pen') { Ink.penDown = true; Ink.penUpAt = performance.now(); Ink.notePen(); } }, true);
{ const up = e => { if (e.pointerType === 'pen') { Ink.penDown = false; Ink.penUpAt = performance.now(); } }; document.addEventListener('pointerup', up, true); document.addEventListener('pointercancel', up, true); }
document.addEventListener('pointermove', e => { if (e.pointerType === 'pen') Ink.penUpAt = performance.now(); }, { capture: true, passive: true });
const inkCurOn = e => { if (e.buttons) return; const box = e.target.closest && e.target.closest('.drawbox.edit'); if (box) INK_CUR.apply(box, e.pointerType === 'pen'); };
document.addEventListener('pointerover', inkCurOn, true); document.addEventListener('pointermove', inkCurOn, { capture: true, passive: true });
// drag the bottom edge of a drawing to give it more (or less) room — never cutting off what's drawn
document.addEventListener('pointerdown', e => {
  const h = e.target.closest && e.target.closest('.dgrow'); if (!h) return;
  e.preventDefault(); e.stopPropagation();
  const blk = h.closest('.blk'); const id = blk && blk.dataset.id; const b = id && state.blocks.get(id); if (!b || !b.ink) return;
  const box = blk.querySelector('.drawbox'); if (!box) return; const ink = Ink.data(b); const k = box.clientWidth / (ink.w || 1000);
  let minH = 60; for (const st of ink.strokes || []) { const bb = Ink.bboxOf(st, ink); minH = Math.max(minH, bb.y + bb.h + 8); } for (const sh of ink.shapes || []) minH = Math.max(minH, (sh.y || 0) + (sh.h || 0) + 8, (sh.y1 || 0) + 8, (sh.y2 || 0) + 8);
  const y0 = e.clientY, h0 = ink.h || 420; let nh = h0; try { h.setPointerCapture(e.pointerId); } catch (er) {} blk.classList.add('dresizing');
  const mv = (ev) => { nh = Math.max(Math.ceil(minH), Math.round(h0 + (ev.clientY - y0) / k)); box.style.height = (nh * k) + 'px'; };
  const up = () => { h.removeEventListener('pointermove', mv); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); blk.classList.remove('dresizing');
    if (nh !== h0) { change('resize drawing', [id], () => { ink.h = nh; if (ink.ih && ink.ih > nh) ink.ih = nh; }); Store.saveBlock(state.docId, b, 0); }
    const c = Ink.ctl[id]; if (c && c.box && c.box.isConnected) c.repaint(); else { const sl = blk.querySelector('.slot'); if (sl) sl.dataset.sig = ''; renderBlock(b); } };
  h.addEventListener('pointermove', mv); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
}, true);
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('.dgrow')) { e.stopPropagation(); e.preventDefault(); } }, true);
let inkSc = 0; document.addEventListener('scroll', () => { if (!inkSc) inkSc = requestAnimationFrame(() => { inkSc = 0; Ink.onScroll(); }); }, { capture: true, passive: true });
// drawings are drawn for the width they have: again when it changes (the window, or a panel opening beside the notes)
let inkRz, inkW = 0; const inkFit = () => { clearTimeout(inkRz); inkRz = setTimeout(() => document.querySelectorAll('.drawbox[data-ink]').forEach(box => { const id = box.dataset.ink; const b = inkB(id); if (!b) return; const c = Ink.ctl[id]; if (c && c.box === box) c.repaint(); else Ink.paint(box, b.ink || {}); }), 150); }; window.addEventListener('resize', inkFit);
if (window.ResizeObserver) new ResizeObserver(() => { const w = $('blocks').clientWidth; if (w && w !== inkW) { inkW = w; inkFit(); } }).observe($('blocks'));


// ---------------------------------------------------------------- in-place rich editing: you edit the rendered text. Math shows as math (click,
// arrow or Backspace into it to edit it), bold/italic/highlights show as formatting. The stored text stays the same simple syntax.
// Math is always a formula you can see: $ … $ in the stored text. While you type a sentence, only notation that can't be anything else (x_i, n >= 30)
// turns into one, once, and Backspace gives back what you typed; phrases ("sum from i=1 to n of x_i") are only offered (Tab). js/formula.js decides.
const ZW = '\uFEFF', SENT = '\uE001';
const SF_OP = '(?:[A-Za-z]|' + F.GREEK + ')', SF_WORD = new RegExp('(?:(?:^|[^A-Za-z\\\\])' + SF_OP + '|[)\\]}0-9])(sr|cb|invs)$'), SF_NUM = new RegExp('(?:^|[^A-Za-z0-9_^.\\\\{])' + SF_OP + '\\d$');
const autoMathOn = () => lsGet('nb.automath') !== 'off';
const bareTex = (s) => String(s == null ? '' : s).replace(/^\s*[\uE0A0\uE0A1]/, '');
// same formula? (compares what KaTeX would draw, so spacing and brace style don't matter)
const mmlOf = t => { try { return katex.renderToString(tidyTex(t), { output: 'mathml', throwOnError: true, macros: Object.assign({}, KMAC), strict: false }).replace(/<annotation[\s\S]*?<\/annotation>/, '').replace(/\s+/g, '').replace(/ ?(stretchy|fence|lspace|rspace|separator)="[^"]*"/g, '').replace(/<mo>[|∣]<\/mo>/g, '|'); } catch (e) { return null; } };
// a formula as you type it → { tex, err }: err says what is missing or not understood (tex is still the best reading of the rest)
function readFormula(src) {
  const r = F.toTex(src); if (r.err || !r.tex) return r;
  try { katex.renderToString(tidyTex(r.tex), { displayMode: true, throwOnError: true, strict: false, macros: Object.assign({}, KMAC) }); return r; }
  catch (e) { const m = String((e && e.message) || '').match(/Undefined control sequence: (\\[A-Za-z]+|\\.)/); return { tex: r.tex, err: m ? m[1] + ' isn’t a command I know' : 'this can’t be read as a formula yet' }; }
}
const sayErr = (m) => m[0].toUpperCase() + m.slice(1) + '.';
function previewHtml(r, disp) { const h = km(r.tex, disp); return (h.includes(' fbad') ? '' : h) + (r.err ? '<div class="pverr">' + esc(sayErr(r.err)) + '</div>' : ''); }
// what is saved between the $ … $: plain LaTeX as it is; anything with short forms gets the marker (never starts with a bare digit: "$5" is money)
function storeFormula(txt) {
  const t = String(txt || '').trim(); if (!t) return '';
  if (!/^\d/.test(t)) { const a = mmlOf(t); if (a && a === mmlOf(F.toTex(t).tex) && a === mmlOf(C.wordsToTex(t))) return t; }
  return C.FX + t;
}
// a saved formula as the text you edit: what was typed, unless it was read by older rules and would now read differently (then its LaTeX)
function formulaSrc(src, tex) {
  const v = bareTex(src != null ? src : tex).replace(/\uE000/g, ' ').trim(); if (src == null || String(src).startsWith(C.FX)) return v;
  const a = mmlOf(tex); return a == null || /\\textcolor\{#B4462D\}/.test(tex) || a === mmlOf(F.toTex(v).tex) ? v : tex;
}
// plain text boxes (comments, captions, table cells) show and take $ … $ as you type it; the markers are put in when it is saved
const showMath = (v) => String(v || '').replace(/[\uE0A0\uE0A1]/g, '');
function markMath(v, old) {
  v = String(v || ''); const was = new Map(); String(old || '').replace(/[\uE0A0\uE0A1][^$]*/g, m => { was.set(m.slice(1).trim(), m.trim()); return m; });
  let out = '', p = 0; for (const m of C.mathRanges(v)) { const x = v.slice(m.a, m.b); out += v.slice(p, m.a) + (/^[\uE0A0\uE0A1]/.test(x) ? x : was.get(x) || storeFormula(x)); p = m.b; } return out + v.slice(p);
}
// an equation block's text as you edit it, and back
function eqSrcOf(text) {
  const t = String(text || ''), v = bareTex(t); if (!v.trim() || t.startsWith(C.FX)) return v;
  const tex = mathBlockTex(t), a = mmlOf(tex); if (a == null || /\\textcolor\{#B4462D\}/.test(tex) || a === mmlOf(mathBlockTex(C.FX + v))) return v;
  return eqRows(t).map(eqRowTex(t)).join('\n');
}
function eqStore(v) {
  v = String(v || ''); if (!v.trim()) return '';
  return !/^\s*\d/.test(v) && eqRows(v).every(l => { const a = mmlOf(l.replace(/&/g, '')); return a && a === mmlOf(F.toTex(l.replace(/&/g, '')).tex); }) && mmlOf(mathBlockTex(v)) === mmlOf(mathBlockTex(C.FX + v)) ? v : C.FX + v;
}
document.addEventListener('selectionchange', () => {
  const cur = RT.curSrc();
  document.querySelectorAll('.rt .msrc').forEach(sp => { if (sp !== cur) RT.closeSrc(sp, null); });
  if (cur) RT.srcPrev(); else RT.srcPrev(true);
  if (RT._tip) { const s = getSelection(); if (!s.isCollapsed || !RT._tip.d.contains(s.focusNode) || RT.selOff(RT._tip.d)[0] !== RT._tip.c) RT.tip(null); }
});
document.addEventListener('scroll', () => { RT.tip(null); if (RT.curSrc()) RT.srcPrev(); }, true);
const RT = {
  ready: false,
  is(f) { return !!(f && f.classList && f.classList.contains('rt')); },
  atomHtml(tex, disp, src) { return '<span class="matom' + (disp ? ' disp' : '') + '" contenteditable="false" data-tex="' + esc(tex) + '"' + (src != null && src !== tex ? ' data-src="' + esc(src) + '"' : '') + '>' + km(tex, !!disp) + '</span>' + ZW; },
  refLabel(id) { const n = state.nums[id]; return n ? n.label : (state.blocks.get(id) ? 'here' : '?? deleted'); },
  inl(a) {
    // a subscript and a superscript side by side are stacked (x~i~^2^, Σ~i=1~^n^), like in math
    const b = []; for (let k = 0; k < a.length; k++) { const n = a[k], nx = a[k + 1]; if ((n.t === 'sub' && nx && nx.t === 'sup') || (n.t === 'sup' && nx && nx.t === 'sub')) { b.push({ t: '_ss', sub: n.t === 'sub' ? n : nx, sup: n.t === 'sup' ? n : nx }); k++; } else b.push(n); }
    a = b;
    return a.map(n => n.t === '_ss' ? '<span class="sss"><sub>' + RT.inl(n.sub.v) + '</sub><sup>' + RT.inl(n.sup.v) + '</sup></span>' : n.t === 'sub' ? '<sub>' + RT.inl(n.v) + '</sub>' : n.t === 'sup' ? '<sup>' + RT.inl(n.v) + '</sup>' : n.t === 'text' ? esc(n.v) : n.t === 'math' ? RT.atomHtml(n.v, false, n.src) : n.t === 'dmath' ? RT.atomHtml(n.v, true, n.src)
      : n.t === 'b' ? '<b>' + RT.inl(n.v) + '</b>' : n.t === 'i' ? '<i>' + RT.inl(n.v) + '</i>' : n.t === 'u' ? '<u>' + RT.inl(n.v) + '</u>'
      : n.t === 'hl' ? '<mark class="hl hl-' + esc(n.c) + '" data-c="' + esc(n.c) + '">' + RT.inl(n.v) + '</mark>' : n.t === 'ask' ? '<span class="ask">' + RT.inl(n.v) + '</span>'
      : n.t === 'sty' ? '<span class="sty' + (n.c ? ' tc-' + esc(n.c) : '') + (n.s ? ' ts-' + esc(n.s) : '') + '"' + (n.c ? ' data-c="' + esc(n.c) + '"' : '') + (n.s ? ' data-s="' + esc(n.s) + '"' : '') + '>' + RT.inl(n.v) + '</span>'
      : n.t === 'code' ? '<code>' + esc(n.v) + '</code>' : n.t === 'ref' ? '<span class="refc" contenteditable="false" data-id="' + esc(n.id) + '">' + esc(RT.refLabel(n.id)) + '</span>' + ZW
      : n.t === 'cfx' ? esc(n.raw) : '').join(''); // a correction marker is edited as its source text
  },
  // paragraphs (blank-line separated) become blocks with the same spacing as the rendered notes, so nothing shifts when you click in
  html(src) {
    src = String(src || ''); if (!src) return '';
    // list lines are their own rows with the same hanging indent as the rendered list, so nothing shifts when you click in
    return src.split('\n\n').map(par => { if (!par) return '<div class="rtp"><br></div>';
      const ls = par.split('\n'); let h = ''; let prevDiv = false;
      const LI = /^[ \u00a0]*(?:[-•◦▪+☐☑]|\d+[.)])\s/; const isL = ls.map(l => LI.test(l));
      // nesting as the rendered note shows it: a list can only go one level deeper than the item above it (6 stray spaces on a first bullet is still level 0)
      // …and, like the rendered note, a top-level item that switches between numbered and bulleted starts a new list (with a gap before it)
      let depth = -1, ord = null; const brk = ls.map(() => false);
      const lvs = ls.map((l, i) => { if (!isL[i]) { depth = -1; ord = null; return 0; } const lv = Math.min(5, l.match(/^[ \u00a0]*/)[0].length >> 1); const o = /^[ \u00a0]*(\+|\d+[.)])\s/.test(l);
        if (ord === null) ord = o; else if (lv === 0 && o !== ord) { ord = o; depth = -1; brk[i] = true; }
        depth = Math.min(lv, depth + 1); return depth; });
      ls.forEach((l, i) => { const ind = l.match(/^[ \u00a0]*/)[0]; let rest = l.slice(ind.length); if (/^- /.test(rest)) rest = '• ' + rest.slice(2);
        const mm = rest.match(/^([•◦▪+☐☑]|\d+[.)])\s/);
        // text right before / after a list gets the same breathing room as in the rendered note (paragraph / list margins)
        if (mm) { const lv = lvs[i]; const task = /[☐☑]/.test(mm[1]); h += '<div class="rtl' + (task ? ' rtask' : '') + (i > 0 && (!isL[i - 1] || brk[i]) && !/^\s*(\$\$[^$]+\$\$|\$\s[^$]*\s\$)\s*$/.test(ls[i - 1]) ? ' gt' : '') + (i < ls.length - 1 && (!isL[i + 1] || brk[i + 1]) ? ' gb' : '') + '" data-ind="' + ind.length + '" style="--lv:' + lv + ';--mw:' + RT.mw(mm[0]) + 'em">' + (RT.inl(C.parseInline(rest)) || '<br>') + '</div>'; prevDiv = true; }
        else { if (i > 0 && !prevDiv) h += '<br>'; h += '\u00a0'.repeat(ind.length) + RT.inl(C.parseInline(rest)); prevDiv = false; }
      });
      if (/\n$/.test(par)) h += '<br>'; if (!h) h = '<br>';
      return '<div class="rtp">' + h + '</div>'; }).join('');
  },
  // width of a list marker ("• ", "1. ", "☐ ") in em of the note font
  mw(mk) {
    const c = RT._mw || (RT._mw = {}); if (c[mk] != null) return c[mk];
    // measured against a 10em ruler in the same place, so page zoom and font loading can't skew it
    const host = document.getElementById('blocks') || document.body; const box = document.createElement('div'); box.className = 'view'; box.style.cssText = 'position:absolute;visibility:hidden;left:0;top:0;min-height:0;white-space:pre';
    box.innerHTML = '<span style="display:inline-block;width:10em;height:1px"></span><span></span>'; box.lastChild.textContent = mk; host.appendChild(box);
    const em = box.firstChild.getBoundingClientRect().width / 10; const w = em ? box.lastChild.getBoundingClientRect().width / em : 0.6; box.remove();
    if (!RT._mwHook && document.fonts) { RT._mwHook = true; const reset = () => { RT._mw = {}; }; document.fonts.ready.then(reset); try { document.fonts.addEventListener('loadingdone', reset); } catch (e) {} }
    return em ? (c[mk] = Math.round(w * 1000) / 1000) : w; // (the notes are hidden: a guess, not remembered)
  },
  // the selection as note source (*bold*, __underline__, $math$ …), keeping formatting that starts before the selection
  // formulas only partly in the selection: mark them with the LaTeX of the selected part (ser / selPlain use it)
  markPartial(r) { const out = []; for (const c of [r.startContainer, r.endContainer]) { const e = c.nodeType === 1 ? c : c.parentElement; const a = e && e.closest('.matom'); const k = a && a.querySelector('.katex'); if (a && k && !out.includes(a)) { const pt = partialTex(k, r); if (pt) { a.dataset.cpo = pt; out.push(a); } } } return () => out.forEach(a => delete a.dataset.cpo); },
  selMarkup(el, r) {
    const un = RT.markPartial(r); try {
    let n = r.commonAncestorContainer; if (n.nodeType === 3) n = n.parentNode;
    const at = n.closest && n.closest('.matom'); let frag;
    if (at && el.contains(at)) { frag = document.createDocumentFragment(); frag.appendChild(at.cloneNode(true)); n = at.parentNode; } else frag = r.cloneContents();
    while (n && n !== el && el.contains(n)) { if (!(n.tagName === 'DIV' && n.classList.contains('rtp'))) { const w = n.cloneNode(false); w.appendChild(frag); frag = document.createDocumentFragment(); frag.appendChild(w); } n = n.parentNode; }
    const tmp = document.createElement('div'); tmp.appendChild(frag); return RT.ser(tmp);
    } finally { un(); }
  },
  selPlain(r) {
    const un = RT.markPartial(r); const box = document.createElement('div');
    try { const e0 = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement; const at = e0 && e0.closest('.matom'); box.appendChild(at ? at.cloneNode(true) : r.cloneContents()); } finally { un(); }
    box.querySelectorAll('.matom').forEach(a => { const tex = (a.dataset.cpo || a.dataset.tex || '').trim(); a.replaceWith(document.createTextNode(tex ? '$' + tex + '$' : '')); });
    box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
    box.querySelectorAll('br').forEach(b => b.replaceWith('\n')); box.querySelectorAll('.rtp').forEach((p, i) => { if (i) p.prepend('\n\n'); });
    return box.textContent.replace(/[\u200b\uFEFF]/g, '').replace(/\u00a0/g, ' ');
  },
  clipNorm(t) { return String(t || '').replace(/\r/g, '').replace(/[\u200b\uFEFF]/g, '').trim(); },
  // clipboard that came from these notes: its formatted source, or null
  clipMarkup(cd) {
    const html = cd.getData('text/html') || ''; const mm = html.match(/data-nbrt="([^"]*)"/); if (mm) { try { return decodeURIComponent(mm[1].replace(/&amp;/g, '&')); } catch (e) {} }
    const t = cd.getData('text/plain'); if (RT._clip && t && RT.clipNorm(t) === RT.clipNorm(RT._clip.plain)) return RT._clip.markup;
    return null;
  },
  isBlockClip(cd) { return !!clipBlocks(cd); },
  wrapOf(c) {
    const t = c.tagName;
    if (t === 'B' || t === 'STRONG') return ['*', '*']; if (t === 'I' || t === 'EM') return ['_', '_']; if (t === 'U') return ['__', '__'];
    if (t === 'MARK') { const col = c.dataset.c || 'yellow'; return [col === 'yellow' ? '==' : '=={' + col + '}', '==']; }
    if (t === 'SUB' || t === 'SUP') { const k = t === 'SUB' ? '~' : '^'; const x = c.textContent.replace(/[\u200b\uFEFF]/g, ''); if (!x) return ['', '']; return /[\s~^$]/.test(x) ? [k + '{', '}' + k] : [k, k]; }
    if (t === 'CODE') return ['`', '`']; if (t === 'SPAN' && c.classList.contains('ask')) return ['??', '??'];
    if (t === 'SPAN' && c.classList.contains('sty')) { const sp = [c.dataset.c ? 'c=' + c.dataset.c : '', c.dataset.s ? 's=' + c.dataset.s : ''].filter(Boolean).join(','); return sp ? ['%%{' + sp + '}', '%%'] : ['', '']; }
    if (t === 'SPAN' && /bold|[6-9]00/.test(c.style.fontWeight || '')) return ['*', '*']; if (t === 'SPAN' && c.style.fontStyle === 'italic') return ['_', '_'];
    return ['', ''];
  },
  // a text node's characters as they are stored: what is on the page as plain words must not come back as markup, so a literal $ is \$ and
  // a ^ or ~ that would read as a super/subscript ("x^2+y^2") gets a \ too (not inside `code`)
  units(n) {
    const d = n.data, u = [...Array(d.length)].map((_, i) => /[\u200b\uFEFF\uE001]/.test(d[i]) ? '' : /[\u00a0\uE000]/.test(d[i]) ? ' ' : d[i]);
    if (/[$^~]/.test(d) && !(n.parentElement && n.parentElement.closest('code'))) for (let i = 0; i < d.length; i++) if (d[i] === '$' || (/[\^~]/.test(d[i]) && d[i - 1] !== d[i] && RT.scr[d[i]].test(d.slice(i + 1)))) u[i] = '\\' + d[i];
    return u;
  },
  scr: { '^': /^(?:[^\s~^$]+\^|\{[^\n$]+?\}\^)/, '~': /^(?:[^\s~^$]+~|\{[^\n$]+?\}~)/ },
  // DOM -> source. With `stop` ({node, offset}) returns the source text before that DOM position.
  ser(root, stop) {
    const STOP = {}; let out = '';
    const walk = (n) => {
      for (let i = 0; i < n.childNodes.length; i++) {
        if (stop && stop.node === n && stop.offset === i) throw STOP;
        const c = n.childNodes[i];
        if (c.nodeType === 3) { const u = RT.units(c); if (stop && stop.node === c) { out += u.slice(0, stop.offset).join(''); throw STOP; } out += u.join(''); continue; }
        if (c.nodeType !== 1) continue;
        if (c.classList.contains('matom')) { const tex = (c.dataset.cpo ? c.dataset.cpo : c.dataset.src != null ? c.dataset.src : c.dataset.tex || '').replace(/\uE000/g, ' ').trim(); if (tex) out += c.classList.contains('disp') ? '$ ' + tex + ' $' : '$' + tex + '$'; if (stop && c.contains(stop.node)) throw STOP; continue; }
        if (c.classList.contains('refc')) { out += '@[' + c.dataset.id + ']'; if (stop && c.contains(stop.node)) throw STOP; continue; }
        if (c.classList.contains('msrc')) { // a formula being typed is saved as it stands
          const dp = c.classList.contains('disp') ? ' ' : '', t = RT.srcText(c), body = t.replace(/(^|[^\\])\$/g, '$1').trim(), same = c.dataset.orig != null && body === c.dataset.orig.trim();
          const v = same ? (c.dataset.src != null ? c.dataset.src : c.dataset.tex) : C.FX + body;
          if (stop && c.contains(stop.node)) { out += '$' + dp + v.slice(0, v.length - body.length) + RT.srcText(c, null, stop).trimStart(); throw STOP; }
          if (body) out += '$' + dp + v + dp + '$'; continue;
        }
        if (c.tagName === 'BR') { out += '\n'; continue; }
        if (c.tagName === 'DIV' && c.classList.contains('rtp')) {
          if (c.previousSibling) out += '\n\n';
          if (c.childNodes.length === 1 && c.firstChild.nodeName === 'BR') { if (stop && c.contains(stop.node) || (stop && stop.node === c)) throw STOP; continue; }
          walk(c);
          if (c.lastChild && c.lastChild.nodeName === 'BR' && out.endsWith('\n') && !(c.lastChild.previousSibling && c.lastChild.previousSibling.nodeName === 'DIV')) out = out.slice(0, -1);
          continue;
        }
        if (c.tagName === 'DIV' && c.classList.contains('rtl')) {
          if (out && !out.endsWith('\n')) out += '\n'; out += ' '.repeat(+c.dataset.ind || 0); walk(c);
          let nx = c.nextSibling; while (nx && nx.nodeType === 3 && !nx.data.replace(/[\u200b\uFEFF]/g, '')) nx = nx.nextSibling;
          if (nx && nx.nodeName !== 'BR' && nx.nodeName !== 'DIV') out += '\n';
          continue;
        }
        if (c.tagName === 'DIV' || c.tagName === 'P') { if (out && !out.endsWith('\n')) out += '\n'; walk(c); continue; }
        const w = RT.wrapOf(c);
        if (!w[0]) { walk(c); continue; }
        const save = out; out = '';
        try { walk(c); } catch (e) { if (e === STOP) out = save + (out ? w[0] : '') + out; throw e; }
        const inner = out; out = save;
        if (inner.trim()) { const lead = inner.match(/^\s*/)[0], trail = inner.match(/\s*$/)[0]; out += lead + w[0] + inner.trim() + w[1] + trail; } else out += inner;
      }
      if (stop && stop.node === n && stop.offset === n.childNodes.length) throw STOP;
    };
    try { walk(root); } catch (e) { if (e !== STOP) throw e; return out; }
    if (stop) return out;
    if (root.lastChild && root.lastChild.nodeName === 'BR' && out.endsWith('\n')) out = out.slice(0, -1);
    return out;
  },
  // source offset -> DOM position (by measuring the source up to candidate positions)
  pos(root, target) {
    let best = null;
    const tryAt = (node, off) => { const l = RT.ser(root, { node, offset: off }).length; return l; };
    const walk = (n) => {
      for (let i = 0; i < n.childNodes.length; i++) {
        const c = n.childNodes[i];
        if (c.nodeType === 3) {
          const u = RT.units(c), len = u.join('').length, L0 = len ? tryAt(c, c.data.length) - len : tryAt(c, 0); // (counted from the end: the opening mark of *bold* is only there once it has text)
          if (L0 > target) { if (!best || tryAt(best.node, best.offset) < target) best = { node: c, offset: 0 }; return true; } // inside a list row's indentation: start of the row
          if (L0 + len >= target) {
            let k = 0, acc = L0; while (k < c.data.length && (acc < target || c.data[k] === ZW)) { acc += u[k].length; k++; }
            best = { node: c, offset: k }; if (acc >= target && (k >= c.data.length ? true : c.data[k] !== ZW)) return true;
          }
          continue;
        }
        if (c.nodeType !== 1) continue;
        if (c.classList.contains('matom') || c.classList.contains('refc') || c.tagName === 'BR') {
          const L0 = tryAt(n, i); if (L0 >= target) { best = { node: n, offset: i }; return true; }
          best = { node: n, offset: i + 1 }; continue;
        }
        if (walk(c)) return true;
      }
      return false;
    };
    walk(root);
    if (!best) { let o = root.childNodes.length; if (root.lastChild && root.lastChild.nodeName === 'BR') o--; best = { node: root, offset: Math.max(0, o) }; }
    return best;
  },
  selOff(el) {
    const s = getSelection(); const len = () => RT.ser(el).length;
    if (!s || !s.rangeCount) return [len(), len()];
    const r = s.getRangeAt(0); if (!el.contains(r.startContainer)) return el._last || [len(), len()];
    const a = RT.ser(el, { node: r.startContainer, offset: r.startOffset }).length;
    const b = r.collapsed ? a : RT.ser(el, { node: r.endContainer, offset: r.endOffset }).length;
    el._last = [a, b]; return [a, b];
  },
  setSel(el, a, b) {
    if (!el.isConnected) return;
    const s = getSelection(); const r = document.createRange();
    const p = RT.pos(el, a); r.setStart(p.node, p.offset);
    if (b != null && b !== a) { const q = RT.pos(el, b); r.setEnd(q.node, q.offset); } else r.collapse(true);
    s.removeAllRanges(); s.addRange(r); el._last = [a, b == null ? a : b];
  },
  // a caret inside a formula's source (or between \ and its character) moves to after it
  outOfMath(src, c) {
    for (const m of C.mathRanges(src)) if (c > m.at && c < m.end) return m.end;
    return src[c - 1] === '\\' && /[$^~]/.test(src[c] || '') ? c + 1 : c;
  },
  // re-render keeping the caret: a marker char rides along through the parse
  render(el, src, caret) {
    if (caret == null) { el.innerHTML = RT.html(src); RT.upd(el); return; }
    caret = RT.outOfMath(src, caret);
    const marked = src.slice(0, caret) + SENT + src.slice(caret);
    el.innerHTML = RT.html(marked);
    let placed = false;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) { const k = n.data.indexOf(SENT); if (k < 0) continue; n.data = n.data.slice(0, k) + n.data.slice(k + 1); if (!n.data) n.data = ZW; if (!placed) { const s = getSelection(); const r = document.createRange(); let o = n.data === ZW ? 1 : k; while (o < n.data.length && n.data[o] === ZW) o++; r.setStart(n, o); r.collapse(true); s.removeAllRanges(); s.addRange(r); placed = true; } }
    if (!placed) RT.setSel(el, Math.min(caret, RT.ser(el).length));
    RT.upd(el);
  },
  upd(el) { el.classList.toggle('empty', !el.textContent.replace(/\uFEFF/g, '').trim() && !el.querySelector('.matom,.refc'));
    // a display formula that ends its paragraph (only the caret spot after it) shouldn't add an empty line the rendered note doesn't have
    el.querySelectorAll('.matom.disp').forEach(a => { let n = a.nextSibling; while (n && n.nodeType === 3 && !n.data.replace(/[\u200b\uFEFF]/g, '')) n = n.nextSibling; a.classList.toggle('dend', !n || (n.nodeType === 1 && n.tagName === 'DIV')); a.classList.toggle('dnl', !!n && n.nodeName === 'BR' && !!n.nextSibling); a.classList.toggle('dpar', !n && !!a.parentElement && a.parentElement.classList.contains('rtp') && !!a.parentElement.nextElementSibling); }); },
  insert(el, text) {
    const [a, b] = RT.selOff(el); const v = RT.ser(el); let t = text; if (el.dataset.single) t = t.replace(/\n+/g, ' ');
    RT.push(el); RT.render(el, v.slice(0, a) + t + v.slice(b), a + t.length); RT.fire(el, 'insertReplacementText');
  },
  // superscript / subscript at the caret (⌘. / ⌘,): the caret goes into a real <sup>/<sub> (a zero-width space holds it there, so you SEE it
  // move up / down); pressing the same again puts it back on the line, like Google Docs
  scriptEl() { const sl = getSelection(); if (!sl || !sl.rangeCount) return null; const n = sl.anchorNode; const el = n && (n.nodeType === 1 ? n : n.parentElement); return el && el.closest('sub,sup'); },
  caretAfter(node, text) { const t = document.createTextNode(text || '\u200b'); node.after(t); const r = document.createRange(); r.setStart(t, t.length); r.collapse(true); const sl = getSelection(); sl.removeAllRanges(); sl.addRange(r); return t; },
  script(d, tag) {
    RT.push(d); const cur = RT.scriptEl(); const sl = getSelection();
    if (cur && d.contains(cur)) { // already in one: same kind → back to the line; the other kind → leave it and start that one
      RT.scriptTidy(cur); if (cur.tagName === tag) { RT.caretAfter(cur); RT.push(d); RT.fire(d); return; }
      const nx = document.createElement(tag); cur.after(nx); nx.textContent = '\u200b';
      const r = document.createRange(); r.setStart(nx.firstChild, 1); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); RT.push(d); RT.fire(d); return;
    }
    const r0 = sl.getRangeAt(0); const nx = document.createElement(tag); nx.textContent = '\u200b'; r0.insertNode(nx);
    { let pv = nx.previousSibling; while (pv && pv.nodeType === 3 && !pv.data.replace(/[\u200b\uFEFF]/g, '')) pv = pv.previousSibling; // right after a script of the same kind: carry on in it
      if (pv && pv.nodeType === 1 && pv.tagName === tag) { nx.remove(); const t = document.createTextNode('\u200b'); pv.appendChild(t); const r1 = document.createRange(); r1.setStart(t, 1); r1.collapse(true); sl.removeAllRanges(); sl.addRange(r1); RT.push(d); RT.fire(d); return; } }
    const r = document.createRange(); r.setStart(nx.firstChild, 1); r.collapse(true); sl.removeAllRanges(); sl.addRange(r); RT.push(d); RT.fire(d);
  },
  scriptTidy(el) { const t = el.textContent.replace(/[\u200b\uFEFF]/g, ''); if (!t) { el.remove(); return; } const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let x; const ns = []; while ((x = w.nextNode())) ns.push(x); ns.forEach(z => { if (/[\u200b\uFEFF]/.test(z.data)) z.data = z.data.replace(/[\u200b\uFEFF]/g, ''); }); },
  fire(el, type) { el._noHist = true; el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: type || 'insertReplacementText' })); el._noHist = false; },
  // own undo stack per field (the browser's can't undo our re-renders)
  push(el) { const H = el._h; if (!H) return; const v = RT.ser(el); if (H.st[H.i] && H.st[H.i].v === v) return; H.st.length = H.i + 1; H.st.push({ v, c: RT.selOff(el)[0] }); H.i++; H.t = 0; },
  hist(el, type, data) {
    if (el._noHist || !el._h) return; const H = el._h; const v = RT.ser(el); const c = RT.selOff(el)[0];
    if (H.st[H.i] && H.st[H.i].v === v) return;
    const coalesce = Date.now() - H.t < 900 && /^insertText|^deleteContent/.test(type || '') && !/\s/.test(data || '') && H.i > 0 && H.st[H.i].typing;
    if (coalesce) H.st[H.i] = { v, c, typing: true }; else { H.st.length = H.i + 1; H.st.push({ v, c, typing: /^insertText|^deleteContent/.test(type || '') }); H.i++; }
    H.t = Date.now(); if (H.st.length > 300) { H.st.shift(); H.i--; }
  },
  undo(el, dir) {
    const H = el._h; if (!H) return false; const cur = RT.ser(el);
    if (dir > 0) { if (H.i >= H.st.length - 1) return false; H.i++; } else { if (H.st[H.i].v !== cur) { H.st.length = H.i + 1; H.st.push({ v: cur, c: RT.selOff(el)[0] }); H.i++; } if (H.i <= 0) return false; H.i--; }
    const s = H.st[H.i]; let p = 0, q = 0; while (p < cur.length && p < s.v.length && cur[p] === s.v[p]) p++; while (q < cur.length - p && q < s.v.length - p && cur[cur.length - 1 - q] === s.v[s.v.length - 1 - q]) q++;
    let c = s.v.length - q; while (c > 0 && /[*_=?`$]/.test(s.v[c - 1]) && /[*_=?`$]/.test(s.v[c] || '')) c--; // (never between two marks: "*|*")
    RT.render(el, s.v, cur === s.v ? Math.min(s.c, s.v.length) : c); RT.fire(el, dir > 0 ? 'historyRedo' : 'historyUndo'); H.t = 0; return true; // the caret goes where the text changed
  },
  hasMarkup(el) {
    const re = /(^|[\s(])\*[^*\s][^*]*\*|==[^=\s][^=]*==|\?\?[^?\s][^?]*\?\?|`[^`]+`|@\[[^\]]+\]|__[^_\s][^_]*__/;
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
    while ((n = tw.nextNode())) { if (n.parentElement.closest('code,.matom,.refc,.msrc')) continue; if (re.test(n.data.replace(/\uFEFF/g, ''))) return true; }
    return false;
  },
  near(el, dir) { // atom right before (dir<0) / after (dir>0) the caret, skipping zero-width spaces
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return null; let n = s.focusNode, o = s.focusOffset;
    if (n.nodeType === 3) { const d = n.data; if (dir < 0) { let k = o; while (k > 0 && d[k - 1] === ZW) k--; if (k > 0) return null; } else { let k = o; while (k < d.length && d[k] === ZW) k++; if (k < d.length) return null; } }
    else { const c = dir < 0 ? n.childNodes[o - 1] : n.childNodes[o]; if (c && c.nodeType === 1 && c.classList.contains('matom')) return c; if (c && c.nodeType === 3 && /^\uFEFF*$/.test(c.data)) { n = c; } else return null; }
    let sib = dir < 0 ? n.previousSibling : n.nextSibling;
    while (sib && sib.nodeType === 3 && /^\uFEFF*$/.test(sib.data)) sib = dir < 0 ? sib.previousSibling : sib.nextSibling;
    return sib && sib.nodeType === 1 && sib.classList.contains('matom') && el.contains(sib) ? sib : null;
  },
  // ---- math while typing a sentence
  // the line up to the caret, or null (inside code, a formula, a sub/superscript, or with something selected)
  lineAt(d) {
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed || !d.contains(s.focusNode)) return null; const n = s.focusNode, h = n.nodeType === 1 ? n : n.parentElement;
    if (h.closest('code,.matom,.refc,.msrc,sub,sup')) return null; const pre = RT.ser(d, { node: n, offset: s.focusOffset }), ls = pre.lastIndexOf('\n') + 1; return { v: RT.ser(d), c: pre.length, ls, line: pre.slice(ls) };
  },
  lineOf(v, c) { const ls = v.lastIndexOf('\n', c - 1) + 1; return { v, c, ls, line: v.slice(ls, c) }; },
  // what you undid stays undone: the words, with what stood before them
  _no: [],
  reject(pre, raw) { if (raw) RT._no.push({ pre, raw }); if (RT._no.length > 200) RT._no.shift(); },
  rejected(line, h) { return RT._no.some(r => { const k = line.lastIndexOf(r.pre + r.raw); return k >= 0 && k + r.pre.length < h.to && k + r.pre.length + r.raw.length > h.from; }); },
  // the notation just finished before the caret becomes a formula
  auto(d, at) {
    if (!autoMathOn()) return false; at = at || RT.lineAt(d); if (!at || !/[_^\\=<>~|(+\-]/.test(at.line)) return false;
    const h = F.prose(at.line, x => !RT.rejected(at.line, x) && !readFormula(x.src).err); return !!h && RT.place(d, at.ls + h.from, at.ls + h.to, h.src);
  },
  // replace the source range a…b (plain words, maybe with formulas in them) by one formula; Backspace or ⌘Z right after puts it back
  place(d, a, b, src, disp) {
    const v0 = RT.ser(d), c0 = RT.selOff(d)[0], p = RT.pos(d, a), q = RT.pos(d, b), host = x => x.nodeType === 1 ? x : x.parentElement; if (host(p.node) !== host(q.node)) return false;
    RT.push(d); const live = document.activeElement === d; const r = document.createRange(); r.setStart(p.node, p.offset); r.setEnd(q.node, q.offset); const frag = r.extractContents();
    const st = storeFormula(src), tmp = document.createElement('span'); tmp.innerHTML = RT.atomHtml(C.wordsToTex(st), !!disp, st); const atom = tmp.firstChild, z = tmp.lastChild; r.insertNode(z); r.insertNode(atom); RT.dropEmpty(atom, z);
    const v1 = RT.ser(d), c1 = Math.max(0, c0 >= b ? c0 + v1.length - v0.length : a + v1.length - v0.length + (b - a)); if (live) RT.setSel(d, c1); RT.fire(d); RT.push(d);
    const ls = v0.lastIndexOf('\n', a - 1) + 1; d._conv = { atom, z, frag, v1, c1, c0, raw: v0.slice(a, b), pre: v0.slice(Math.max(ls, a - 12), a) }; return true;
  },
  dropEmpty(atom, z) { for (const n of [atom.previousSibling, z.nextSibling]) if (n && n.nodeType === 3 && !n.data) n.remove(); },
  unconv(d) {
    const k = d._conv; if (!k || !k.atom.isConnected || RT.selOff(d)[0] !== k.c1 || RT.ser(d) !== k.v1) return false; d._conv = null;
    k.atom.replaceWith(k.frag); if (k.z.data.startsWith(ZW)) k.z.data = k.z.data.slice(1); d.normalize(); const H = d._h; if (H && H.i > 0 && H.st[H.i].v === k.v1) { H.st.length = H.i; H.i--; }
    RT.reject(k.pre, k.raw); RT.setSel(d, k.c0); RT.fire(d); RT.push(d); RT.tip(null); return true;
  },
  // the formula a phrase would make, offered next to the caret: Tab (or a tap) takes it, typing on ignores it, Esc hides it
  tip(d) {
    let el = $('mathTip'); const off = () => { if (el) el.hidden = true; RT._tip = null; }; if (!d || !autoMathOn() || (state.ac && document.body.contains(state.ac.el))) return off();
    const at = RT.lineAt(d), h = at && F.suggest(at.line); if (!h || RT.rejected(at.line, h)) return off(); const r = readFormula(h.src); if (r.err) return off();
    if (!el) { el = document.createElement('button'); el.type = 'button'; el.id = 'mathTip'; el.className = 'mathtip'; el.tabIndex = -1; document.body.appendChild(el); el.addEventListener('pointerdown', e => { e.preventDefault(); RT.takeTip(); }); }
    el.innerHTML = km(r.tex, false) + '<kbd>Tab</kbd>'; el.setAttribute('aria-label', 'Turn “' + showMath(at.line.slice(h.from, h.to)).replace(/\$/g, '') + '” into a formula'); el.hidden = false;
    const s = getSelection().getRangeAt(0).cloneRange(); let b = s.getBoundingClientRect(); if (!b.height && s.startContainer.nodeType === 3 && s.startOffset) { s.setStart(s.startContainer, s.startOffset - 1); b = s.getBoundingClientRect(); b = { left: b.right, right: b.right, top: b.top, bottom: b.bottom, height: b.height }; } if (!b.height) return off();
    el.style.left = Math.max(8, Math.min(innerWidth - el.offsetWidth - 8, b.left + 4)) + 'px'; el.style.top = (b.bottom + 6 + el.offsetHeight > innerHeight ? b.top - el.offsetHeight - 6 : b.bottom + 6) + 'px';
    RT._tip = { d, v: at.v, c: at.c, from: at.ls + h.from, to: at.ls + h.to, src: h.src, line: at.line, h };
  },
  takeTip() { const t = RT._tip; RT.tip(null); return !!t && RT.ser(t.d) === t.v && RT.place(t.d, t.from, t.to, t.src); },
  // leaving the block: finish what was being typed
  leave(root) { if (!root) return; RT.closeAllSrc(root, null); RT.tip(null); root.querySelectorAll('.rt').forEach(d => { if (d._tv != null && d._tv === RT.ser(d)) RT.auto(d, RT.lineOf(d._tv, d._tc)); }); },
  // $ just typed in a sentence: closes the "$ …" before it if that reads as math, otherwise opens a formula
  dollar(d) {
    const s = getSelection(), n = s.focusNode, o = s.focusOffset; if (!n || n.nodeType !== 3 || n.data[o - 1] !== '$' || n.parentElement.closest('code,.matom,.refc,sub,sup')) return false;
    const drop = (from) => { n.deleteData(from, o - from); const r = document.createRange(); r.setStart(n, from); r.collapse(true); s.removeAllRanges(); s.addRange(r); };
    if (n.data[o - 2] === '\\') { n.deleteData(o - 2, 1); RT.push(d); RT.fire(d); return true; } // \$ is a dollar sign
    const at = RT.lineOf(RT.ser(d), RT.selOff(d)[0]), line = at.line.slice(0, -2), k = line.lastIndexOf('\\$');
    if (k >= 0) { const t = showMath(line.slice(k + 2)).replace(/\$/g, ''), sp0 = /^\s/.test(t), sp1 = /\s$/.test(t);
      if (t.trim() && sp0 === sp1 && !/[-+*\/=,(<>~]\s*$/.test(t) && !(/^\s*\d/.test(t) && (sp1 || (t.match(/[A-Za-z]{3,}/g) || []).some(w => !F.known(w)))) && RT.place(d, at.ls + k, at.c, t, sp0)) return true; }
    drop(o - 1); RT.openNew(d, '$'); return true;
  },
  // "mk" → a formula, "dm" → a displayed one (then a space or Tab; tail = 1 when the space is already typed)
  trigger(d, tail) {
    const s = getSelection(); if (!s.rangeCount || !s.isCollapsed) return false; const n = s.focusNode, o = s.focusOffset; if (!n || n.nodeType !== 3 || !d.contains(n) || n.parentElement.closest('code,.matom,.refc,.msrc,sub,sup')) return false;
    const m = n.data.slice(0, o).match(tail ? /(?:^|[^A-Za-z0-9\\$_])((mk|dm)[ \u00a0])$/ : /(?:^|[^A-Za-z0-9\\$_])((mk|dm))$/); if (!m) return false; const from = o - m[1].length;
    n.deleteData(from, m[1].length); const r = document.createRange(); r.setStart(n, from); r.collapse(true); s.removeAllRanges(); s.addRange(r); RT.openNew(d, m[1], m[2] === 'dm'); return true;
  },
  // ---- a formula open for editing: its source in the line, the finished math above it. typed = what opened it (null for an existing formula)
  srcEl(text, disp) { const sp = document.createElement('span'); sp.className = 'msrc' + (disp ? ' disp' : ''); sp.textContent = '\u200b' + text; sp._hist = [{ t: '\u200b' + text, o: text.length }]; sp._hi = 0; return sp; }, // (the zero-width space keeps the caret inside at the very start)
  srcText(sp, a, b) { const r = document.createRange(); r.selectNodeContents(sp); if (a) r.setStart(a.node, a.offset); if (b) r.setEnd(b.node, b.offset); return r.toString().replace(/[\u200b\uFEFF\uE001]/g, '').replace(/\u00a0/g, ' '); },
  srcCaret(sp, pos) { sp.normalize(); const t = sp.firstChild || sp.appendChild(document.createTextNode('\u200b')); const r = document.createRange(); r.setStart(t, Math.min(pos + 1, t.data.length)); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); },
  openNew(d, typed, disp, text) {
    let s = getSelection(); if (!s.rangeCount || !d.contains(s.anchorNode)) { RT.setSel(d, RT.ser(d).length); s = getSelection(); } if (document.activeElement !== d) d.focus({ preventScroll: true });
    RT.push(d); const r = getSelection().getRangeAt(0); r.deleteContents(); const at = (text || '').indexOf('\u2038'); const sp = RT.srcEl((text || '').replace('\u2038', ''), disp); sp.dataset.typed = typed || ''; const z = document.createTextNode(ZW); r.insertNode(z); r.insertNode(sp); RT.dropEmpty(sp, z);
    RT.srcCaret(sp, at >= 0 ? at : (text || '').length); RT.fire(d); RT.srcPrev(); return sp;
  },
  openAtom(atom, how) {
    const el = atom.closest('.rt'); if (!el) return; how = how || {}; RT.push(el); RT.tip(null);
    const disp = atom.classList.contains('disp'), tex0 = atom.dataset.tex || '', src0 = atom.dataset.src, words = formulaSrc(src0, tex0), r0 = atom.getBoundingClientRect();
    const sp = RT.srcEl(words, disp); sp.dataset.tex = tex0; if (src0 != null) sp.dataset.src = src0; sp.dataset.orig = words; atom.replaceWith(sp);
    let pos = how.at === 'start' ? 0 : words.length; if (how.x != null && r0.width > 0) pos = Math.max(0, Math.min(words.length, Math.round((how.x - r0.left) / r0.width * words.length))); // about where you clicked
    el.focus({ preventScroll: true }); RT.srcCaret(sp, pos); RT.srcPrev();
  },
  curSrc() { const s = getSelection(); if (!s.rangeCount) return null; const n = s.focusNode, e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.rt .msrc'); },
  // back to finished math (nothing changed: exactly the formula it was). where: 'before' / 'after' puts the caret there, null leaves it alone
  closeSrc(sp, where, byDollar) {
    if (!sp || !sp.isConnected) return; const el = sp.closest('.rt'), disp = sp.classList.contains('disp'), txt = RT.srcText(sp).replace(/(^|[^\\])\$/g, '$1').trim(); const s = getSelection(), r = document.createRange();
    if (!txt) { r.setStartBefore(sp); sp.remove(); }
    else if (sp.dataset.typed === '$' && !byDollar && /^\d[\d.,]*(?:[kKmMbB%]|bn)?[.,;:!?)]*$/.test(txt)) { const t = document.createTextNode('$' + txt); sp.replaceWith(t); r.setStart(t, t.data.length); } // "$5" at the end of a line is money
    else {
      const same = sp.dataset.orig != null && txt === sp.dataset.orig.trim(), src = same ? sp.dataset.src : storeFormula(txt), tex = same ? sp.dataset.tex : C.wordsToTex(src);
      const tmp = document.createElement('span'); tmp.innerHTML = RT.atomHtml(tex, disp, src); const atom = tmp.firstChild; sp.replaceWith(atom); let z = atom.nextSibling; if (!(z && z.nodeType === 3 && z.data.startsWith(ZW))) { z = document.createTextNode(ZW); atom.after(z); }
      if (where === 'before') r.setStartBefore(atom); else r.setStart(z, 1);
    }
    r.collapse(true); if (where && el) { el.focus({ preventScroll: true }); s.removeAllRanges(); s.addRange(r); } RT.srcPrev(true);
    if (el) { RT.upd(el); RT.fire(el); RT.push(el); }
  },
  closeAllSrc(root, where) { (root || document).querySelectorAll('.rt .msrc').forEach(sp => RT.closeSrc(sp, where)); },
  // it wasn't math after all ("$5 ", "mk sounds good"): back to exactly what was typed
  literal(sp, text) { const el = sp.closest('.rt'), t = document.createTextNode(text), z = sp.nextSibling; sp.replaceWith(t); if (z && z.nodeType === 3 && z.data.startsWith(ZW)) z.data = z.data.slice(1); const r = document.createRange(); r.setStart(t, t.data.length); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); RT.srcPrev(true); RT.upd(el); RT.fire(el); RT.push(el); },
  notMath(typed, t) {
    if (typed === '$') return /^\s/.test(t) || /^\d[\d.,]*(?:\s?[-–\/]\s?\$?\d[\d.,]*)?(?:[kKmMbB%+]|bn)?(?:\/[a-z]+)?[.,;:!?)]*\s$/.test(t) || /^[A-Z][A-Z_]{2,}[\s\/]$/.test(t); // "$ ", "$5 ", "$HOME/"
    const m = typed && typed !== '$$' && t.match(/^([A-Za-z]{2,})[\s.,!?]$/); return !!m && (/^(me|is|it|on|at|of|we|so|my|he|do|go|be|by|as|or|an|up|us|no|am|ok|if|and|for|not|with|you|the|but|are|was|has|can)$/.test(m[1].toLowerCase()) || (m[1].length > 2 && !F.known(m[1])));
  },
  srcInput(sp, data) {
    const d = sp.closest('.rt'), s = getSelection(), n = s.focusNode, o = s.focusOffset, typed = sp.dataset.typed;
    if (data === '$' && n.nodeType === 3 && n.data[o - 1] === '$' && n.data[o - 2] !== '\\') { // $ closes the formula; right after the first one it makes it a displayed equation
      n.deleteData(o - 1, 1); const empty = !RT.srcText(sp).trim(), disp = sp.classList.contains('disp');
      if (empty) { if (typed === '$') { sp.classList.add('disp'); sp.dataset.typed = '$$'; } RT.srcCaret(sp, 0); return; }
      if (typed === '$' && /^\d[\d.,]*\s?[-–\/]$/.test(RT.srcText(sp).trim())) { RT.literal(sp, '$' + RT.srcText(sp).trim() + '$'); RT.dollar(d); return; } // "$5-$10"
      RT.closeSrc(sp, 'after', true); d._swallow = disp; return;
    }
    if (typed === '$$' && data === ' ' && !RT.srcText(sp).trim()) { const b = state.editing && state.blocks.get(state.editing); sp.textContent = '\u200b'; RT.srcCaret(sp, 0); if (b && b.type === 'p' && d.dataset.field === 'text' && !d.querySelector('.matom') && !RT.srcText(d).trim()) { b.text = ''; RT.srcPrev(true); convertBlocks([b.id], 'math'); } return; } // "$$ " in an empty block: a numbered equation
    if (typed != null && data) { const t = RT.srcText(sp); if (RT.notMath(typed, t)) return RT.literal(sp, typed + sp.textContent.replace(/[\u200b\uFEFF]/g, '')); }
    sp._undo = null; if (data && n.nodeType === 3) { const r = RT.shortForm(n.data.slice(0, o)); if (r) { const old = n.data; n.replaceData(o - r.n, r.n, r.ins); const c = document.createRange(); c.setStart(n, o - r.n + r.ins.length); c.collapse(true); s.removeAllRanges(); s.addRange(c); sp._undo = { n, old, o, now: n.data, c: o - r.n + r.ins.length }; } }
    const t = sp.textContent, H = sp._hist; if (H[sp._hi].t !== t) { H.length = ++sp._hi + 0; H.push({ t, o: RT.srcText(sp, null, { node: getSelection().focusNode, offset: getSelection().focusOffset }).length }); }
  },
  // quick forms inside a formula, after one letter, a Greek name or a bracket: xsr → x^2, xcb → x^3, Ainvs → A^(-1), x1 → x_1. Backspace right after undoes it
  shortForm(B) {
    if ((B.match(/"/g) || []).length % 2 || /\\[A-Za-z]*$/.test(B)) return null;
    const m = B.match(SF_WORD); if (m) return { n: m[1].length, ins: { sr: '^2', cb: '^3', invs: '^(-1)' }[m[1]] };
    return SF_NUM.test(B) && !/\\[A-Za-z]/.test(B) ? { n: 1, ins: '_' + B.slice(-1) } : null;
  },
  shortFormTA(f) { const o = f.selectionStart; f._undo = null; if (o !== f.selectionEnd) return; const r = RT.shortForm(f.value.slice(0, o)); if (!r) return; const old = f.value; f.setRangeText(r.ins, o - r.n, o, 'end'); f._undo = { old, o, now: f.value }; },
  // Tab inside brackets or quotes steps out of them
  stepOut(d, o) {
    if ((d.slice(0, o).match(/"/g) || []).length % 2) { const q = d.indexOf('"', o); return q >= 0 ? q + 1 : -1; }
    let dep = 0; for (let i = o; i < d.length; i++) { const c = d[i]; if (c === '\n') break; if ('([{'.includes(c)) dep++; else if (')]}'.includes(c)) { if (!dep) return i + 1; dep--; } }
    return -1;
  },
  srcKey(d, sp, e) { // keys while a formula is open; true = handled
    const k = e.key, mod = MOD(e), s = getSelection(), n = s.focusNode, o = s.focusOffset; if (e.isComposing) return false;
    if (mod && !e.altKey && /^[zy]$/i.test(k)) { // undo inside the formula first, then in the sentence
      const H = sp._hist, i = sp._hi + (k.toLowerCase() === 'y' || e.shiftKey ? 1 : -1); if (i >= H.length) return true;
      if (i < 0) { RT.closeSrc(sp, 'after'); return true; } sp._hi = i; sp.textContent = H[i].t; RT.srcCaret(sp, H[i].o); sp._undo = null; RT.fire(d); RT.srcPrev(); return true; }
    if (mod) return /^[biu]$/i.test(k); if (e.altKey) return false;
    if (k === 'Tab' && !e.shiftKey && n && n.nodeType === 3 && s.isCollapsed) { const to = RT.stepOut(n.data, o); if (to >= 0) { const r = document.createRange(); r.setStart(n, to); r.collapse(true); s.removeAllRanges(); s.addRange(r); return true; } }
    if (k === 'Enter' || k === 'Escape' || k === 'Tab') { RT.closeSrc(sp, k === 'Tab' && e.shiftKey ? 'before' : 'after'); return true; }
    if (!e.shiftKey && (k === 'Home' || k === 'End')) { RT.srcCaret(sp, k === 'Home' ? 0 : RT.srcText(sp).length); return true; }
    if (e.shiftKey || !s.isCollapsed) return false; const at = { node: n, offset: o };
    if (k === 'Backspace') {
      const u = sp._undo; if (u && u.n === n && n.data === u.now && o === u.c) { n.data = u.old; const r = document.createRange(); r.setStart(n, u.o); r.collapse(true); s.removeAllRanges(); s.addRange(r); sp._undo = null; RT.fire(d); RT.srcPrev(); return true; }
      if (!RT.srcText(sp)) { if (/^(mk|dm)/.test(sp.dataset.typed || '') && sp._hist.length === 1) RT.literal(sp, sp.dataset.typed); else RT.closeSrc(sp, 'after'); return true; } }
    if ((k === 'Backspace' || k === 'ArrowLeft') && !RT.srcText(sp, null, at)) { RT.closeSrc(sp, 'before'); return true; }
    if ((k === 'Delete' || k === 'ArrowRight') && !RT.srcText(sp, at)) { RT.closeSrc(sp, 'after'); return true; }
    return false;
  },
  // the finished math above the formula you are typing, with a quiet word about what is missing
  srcPrev(hide) {
    let pv = $('msrcPrev'); const off = () => { if (pv) pv.hidden = true; }, sp = hide ? null : RT.curSrc(); if (!sp) return off();
    const t = RT.srcText(sp).trim(); if (!t || (sp.dataset.typed === '$' && /^\d[\d.,]*$/.test(t))) return off();
    if (!pv) { pv = document.createElement('div'); pv.id = 'msrcPrev'; pv.className = 'msrcprev'; document.body.appendChild(pv); }
    pv.innerHTML = previewHtml(readFormula(t), sp.classList.contains('disp')); pv.hidden = false;
    const b = sp.getBoundingClientRect(), w = pv.offsetWidth, h = pv.offsetHeight; let top = b.top - h - 6; if (top < 8) top = b.bottom + 6;
    pv.style.left = Math.max(8, Math.min(innerWidth - w - 8, sp.classList.contains('disp') ? b.left + b.width / 2 - w / 2 : b.left)) + 'px'; pv.style.top = Math.max(8, top) + 'px';
  },
  // from the symbols palette or a command: src goes in as a finished formula, or open with the caret at ‸
  insertMath(d, src, open) {
    const sp = RT.curSrc(); if (sp && d.contains(sp)) { document.execCommand('insertText', false, src.replace('\u2038', '')); return; }
    if (open || !src) { RT.openNew(d, '', false, src); return; }
    if (document.activeElement !== d) d.focus({ preventScroll: true }); const [a, b] = RT.selOff(d); RT.place(d, a, b, src);
  },
  // the selection cut at line ends: one range per line it touches, each without the line's bullet or number, so a mark never holds a line break
  // (Nov 26, user: "highlighting across bullet point is buggy" — one <mark> used to swallow whole bullet lines and split a bullet in two)
  lineRanges(el, r) {
    const groups = []; let cur = null, brk = 0;
    const lineOf = n => { let x = n.nodeType === 1 ? n : n.parentElement; while (x && x !== el && !/^(DIV|P|LI|H[1-6])$/.test(x.tagName)) x = x.parentElement; return x || el; };
    const wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => n.nodeType === 1
      ? (n.tagName === 'BR' || n.classList.contains('matom') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP)
      : (n.parentElement && n.parentElement.closest('.matom') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    let n;
    while ((n = wk.nextNode())) {
      if (n.nodeType === 1 && n.tagName === 'BR') { brk++; cur = null; continue; }
      if (!r.intersectsNode(n)) continue;
      const ln = lineOf(n); if (!cur || cur.ln !== ln || cur.brk !== brk) { cur = { ln, brk, first: n, last: n }; groups.push(cur); } else cur.last = n;
    }
    const MK = /^[ \u00a0]*(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/;
    return groups.map(g => {
      const x = document.createRange();
      if (g.first.nodeType === 3) x.setStart(g.first, 0); else x.setStartBefore(g.first);
      if (g.last.nodeType === 3) x.setEnd(g.last, g.last.data.length); else x.setEndAfter(g.last);
      if (x.compareBoundaryPoints(Range.START_TO_START, r) < 0) x.setStart(r.startContainer, r.startOffset);
      if (x.compareBoundaryPoints(Range.END_TO_END, r) > 0) x.setEnd(r.endContainer, r.endOffset);
      if (g.ln.classList && g.ln.classList.contains('rtl')) { // leave the bullet / number out
        const t0 = document.createTreeWalker(g.ln, NodeFilter.SHOW_TEXT).nextNode(); const m = t0 && t0.data.match(MK);
        if (m) { const mp = document.createRange(); mp.setStart(t0, m[0].length); if (x.compareBoundaryPoints(Range.START_TO_START, mp) < 0 && x.comparePoint(t0, m[0].length) <= 0) x.setStart(t0, m[0].length); }
      }
      return x;
    }).filter(x => !x.collapsed && x.toString().replace(/[\s\u200b\uFEFF]/g, ''));
  },
  wrapSel(el, make, matchSel) {
    const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0); if (!el.contains(r.commonAncestorContainer)) return;
    RT.push(el);
    const ancOf = (x) => { const c = x.commonAncestorContainer; const a = (c.nodeType === 1 ? c : c.parentElement).closest(matchSel); return a && el.contains(a) ? a : null; };
    const unwrap = (a) => { const p = a.parentNode; while (a.firstChild) p.insertBefore(a.firstChild, a); a.remove(); };
    const anc = ancOf(r);
    if (anc) { unwrap(anc); RT.fire(el); return; }
    if (r.collapsed) { const w = make(); w.textContent = ZW; r.insertNode(w); const r2 = document.createRange(); r2.setStart(w.firstChild, 1); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); RT.fire(el); RT.push(el); return; }
    const parts = RT.lineRanges(el, r);
    // every word selected is already marked: take those marks off (as in the reading view)
    const markedIn = x => { const ms = new Set(); const wk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
      while ((n = wk.nextNode())) { if (!x.intersectsNode(n)) continue; let t = n.data; if (n === x.endContainer) t = t.slice(0, x.endOffset); if (n === x.startContainer) t = t.slice(x.startOffset);
        if (!t.replace(/[\s\u200b\uFEFF]/g, '')) continue; const a = n.parentElement && n.parentElement.closest(matchSel); if (!a || !el.contains(a)) return null; ms.add(a); }
      return ms.size ? ms : null; };
    const sets = parts.map(markedIn);
    if (parts.length && sets.every(Boolean)) { for (const m of sets) for (const a of m) if (a.isConnected) unwrap(a); RT.fire(el); RT.push(el); return; }
    const list = parts.length ? parts : [r]; let last = null;
    for (let i = list.length - 1; i >= 0; i--) { // last line first, so the earlier ranges stay put
      const x = list[i], w = make(); const frag = x.extractContents(); frag.querySelectorAll(matchSel).forEach(unwrap); w.appendChild(frag); x.insertNode(w); if (!last) last = w;
    }
    const r2 = document.createRange(); r2.setStartAfter(last); r2.collapse(true); s.removeAllRanges(); s.addRange(r2);
    RT.fire(el); RT.push(el);
  },
  // colour / size for the selected words (selection stays, so you can pick a size after a colour)
  style(el, o) {
    el.focus(); const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0); if (!el.contains(r.commonAncestorContainer)) return;
    RT.push(el);
    const set = (sp) => { if (o.c !== undefined) { if (o.c) sp.dataset.c = o.c; else delete sp.dataset.c; } if (o.s !== undefined) { if (o.s) sp.dataset.s = o.s; else delete sp.dataset.s; }
      sp.className = 'sty' + (sp.dataset.c ? ' tc-' + sp.dataset.c : '') + (sp.dataset.s ? ' ts-' + sp.dataset.s : ''); if (!sp.dataset.c && !sp.dataset.s) { const p = sp.parentNode; while (sp.firstChild) p.insertBefore(sp.firstChild, sp); sp.remove(); return null; } return sp; };
    const node = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    if (o.clear) { const list = [...el.querySelectorAll('span.sty')].filter(sp => r.intersectsNode(sp) || sp.contains(node)); for (const sp of list) { const p = sp.parentNode; while (sp.firstChild) p.insertBefore(sp.firstChild, sp); sp.remove(); } RT.fire(el); RT.push(el); return; }
    const anc = node.closest('span.sty'); const txt = (x) => x.replace(/[\u200b\uFEFF]/g, '');
    if (anc && el.contains(anc) && (r.collapsed || txt(r.toString()) === txt(anc.textContent))) { set(anc); RT.fire(el); RT.push(el); return; }
    const w = document.createElement('span'); w.className = 'sty';
    if (r.collapsed) { w.textContent = ZW; r.insertNode(w); set(w); const r2 = document.createRange(); r2.setStart(w.firstChild, 1); r2.collapse(true); s.removeAllRanges(); s.addRange(r2); }
    else { // one span per line, like highlights
      const parts = RT.lineRanges(el, r), list = parts.length ? parts : [r]; const made = [];
      for (let i = list.length - 1; i >= 0; i--) { const x = list[i]; const ww = i === list.length - 1 ? w : Object.assign(document.createElement('span'), { className: 'sty' });
        ww.appendChild(x.extractContents()); for (const inner of ww.querySelectorAll('span.sty')) { if (o.c !== undefined) delete inner.dataset.c; if (o.s !== undefined) delete inner.dataset.s; set(inner); } x.insertNode(ww); if (set(ww)) made.unshift(ww); }
      if (made.length) { const r2 = document.createRange(); r2.setStartBefore(made[0]); r2.setEndAfter(made[made.length - 1]); s.removeAllRanges(); s.addRange(r2); } }
    RT.fire(el); RT.push(el);
  },
  // bullets / numbers on the lines the selection touches (press again to remove)
  list(el, kind) {
    const v = RT.ser(el); let [a, b] = RT.selOff(el);
    const ls = v.lastIndexOf('\n', a - 1) + 1; let le = v.indexOf('\n', b); if (le < 0) le = v.length;
    const lines = v.slice(ls, le).split('\n'); const MK = /^([ \u00a0]*)(?:[-•◦▪☐☑]|\+|\d+[.)])\s+/;
    const re_ = kind === 'ul' ? /^[ \u00a0]*[-•◦▪]\s/ : kind === 'task' ? /^[ \u00a0]*[☐☑]\s/ : /^[ \u00a0]*\d+[.)]\s/; const ne_ = lines.filter(l => l.trim()); const all = ne_.length > 0 && ne_.every(l => re_.test(l));
    let n = 0; const out = lines.map(l => { if (!l.trim() && lines.length > 1) return l; const ind = (l.match(/^[ \u00a0]*/) || [''])[0]; const body = l.replace(MK, '').replace(/^[ \u00a0]*/, ''); if (all) return ind + body; n++; return ind + (kind === 'ul' ? '• ' : kind === 'task' ? '☐ ' : n + '. ') + body; });
    const nv = v.slice(0, ls) + out.join('\n') + v.slice(le); RT.push(el);
    const caret = Math.max(ls, Math.min(nv.length, b + (nv.length - v.length)));
    RT.render(el, nv, caret); RT.fire(el, 'insertReplacementText'); RT.push(el);
  },
  // "- " or "* " typed at the start of a line becomes a bullet
  bulletAuto(el) {
    const [a] = RT.selOff(el); const v = RT.ser(el); const ls = v.lastIndexOf('\n', a - 1) + 1; const pre = v.slice(ls, a);
    const m = pre.match(/^([ \u00a0]*)(?:[-*]|\[ ?\]|\[[xX]\]) $/); if (!m) return false; // "- " → bullet, "[] " → box, "[x] " → ticked box
    const mk = /x/i.test(pre) ? '☑ ' : /\[/.test(pre) ? '☐ ' : '• ';
    RT.push(el); RT.render(el, v.slice(0, ls) + m[1] + mk + v.slice(a), ls + m[1].length + 2); RT.fire(el, 'insertReplacementText'); return true;
  },
  // words selected to become math: the sentence's super/subscripts (^2^, ~2~) become the formula's; a phrase ("sum from i=1 to n of x_i") its formula
  selToMath(t) {
    const w = (k, x) => (k === '^' ? '^' : '_') + (x.length > 1 ? '(' + x + ')' : x);
    t = showMath(t).replace(/([\^~])\{([^{}]*)\}\1/g, (m, k, x) => w(k, x)).replace(/([\^~])([^\s~^$]+)\1/g, (m, k, x) => w(k, x)).replace(/\\([\^~])/g, '$1').replace(/\$/g, ' ').replace(/\s+/g, ' ').trim();
    const h = F.suggest(t + ' '); return h && !h.from && h.to >= t.length ? h.src : t;
  },
  format(el, kind) {
    el.focus();
    if (kind === 'sup' || kind === 'sub') { const sl = getSelection(); if (sl && sl.isCollapsed) { RT.script(el, kind === 'sup' ? 'SUP' : 'SUB'); return; } // no selection: the caret moves up / down so you can see it
      RT.push(el); document.execCommand(kind === 'sup' ? 'superscript' : 'subscript'); RT.push(el); RT.fire(el, 'insertReplacementText'); return; } // selected words: the browser's own toggle, like Google Docs
    if (kind === 'bold' || kind === 'italic' || kind === 'underline') { RT.push(el); document.execCommand(kind); RT.push(el); return; }
    if (kind === 'hl') { const c = state.hlColor; RT.wrapSel(el, () => { const m = document.createElement('mark'); m.className = 'hl hl-' + c; m.dataset.c = c; return m; }, 'mark'); return; }
    if (kind === 'code') { RT.wrapSel(el, () => document.createElement('code'), 'code'); return; }
    if (kind === 'ask') { RT.wrapSel(el, () => { const m = document.createElement('span'); m.className = 'ask'; return m; }, 'span.ask'); return; }
    if (kind === 'math' || kind === 'wrapmath') {
      const [a, b] = RT.selOff(el), v = RT.ser(el), txt = b > a ? RT.selToMath(v.slice(a, b)) : ''; if (!txt) { RT.openNew(el, ''); return; }
      if (!RT.place(el, a, b, txt)) { RT.push(el); const st = '$' + storeFormula(txt) + '$'; RT.render(el, v.slice(0, a) + st + v.slice(b), a + st.length); RT.fire(el); RT.push(el); }
      if (kind === 'math') { const at = RT.near(el, -1); if (at) RT.openAtom(at, { at: 'end' }); return; }
      if (kind === 'wrapmath') { const s = getSelection(); const z = s.focusNode; let at = z && z.previousSibling; while (at && at.nodeType === 3 && /^\uFEFF*$/.test(at.data)) at = at.previousSibling; el._wrapped = { atom: at && at.classList && at.classList.contains('matom') ? at : null, t: Date.now() }; }
      return;
    }
  },
  make(v, o) {
    o = o || {}; const d = document.createElement('div'); d.className = 'rt ' + (o.cls || ''); d.contentEditable = 'true'; d.spellcheck = true;
    if (o.ph) d.dataset.ph = o.ph; if (o.single) d.dataset.single = '1';
    d.innerHTML = RT.html(v); RT.attach(d); return d;
  },
  attach(d) {
    if (d._rt) return; d._rt = true;
    Object.defineProperty(d, 'value', { configurable: true, get() { return RT.ser(d); }, set(v) { RT.render(d, String(v || ''), String(v || '').length); } });
    Object.defineProperty(d, 'selectionStart', { configurable: true, get() { return RT.selOff(d)[0]; } });
    Object.defineProperty(d, 'selectionEnd', { configurable: true, get() { return RT.selOff(d)[1]; } });
    d.setSelectionRange = (a, b) => RT.setSel(d, a, b);
    d.setRangeText = (t, a, b) => { const v = RT.ser(d); RT.render(d, v.slice(0, a) + t + v.slice(b), a + t.length); };
    d._h = { st: [{ v: RT.ser(d), c: 0 }], i: 0, t: 0 };
    RT.upd(d);
    d.addEventListener('input', e => {
      RT.upd(d);
      if (e.isComposing || d._noHist) return;
      const t = e.inputType || '', data = t === 'insertText' ? e.data || '' : '', sp = RT.curSrc(), swallow = d._swallow; d._swallow = false; d._tv = null;
      if (sp) { RT.srcInput(sp, data); RT.srcPrev(); RT.tip(null); return; }
      if (data) {
        const s = getSelection(), n = s.focusNode, o = s.focusOffset;
        if (data === '$' && swallow && n.nodeType === 3 && n.data[o - 1] === '$') { n.deleteData(o - 1, 1); RT.setSel(d, RT.selOff(d)[0]); } // the second $ of a closing $$
        else if (data === '$' && RT.dollar(d)) {}
        else if (/[*=?`\]]/.test(data) && RT.hasMarkup(d)) { RT.push(d); RT.render(d, RT.ser(d), RT.selOff(d)[0]); }
        else if (data === ' ' && (RT.bulletAuto(d) || RT.trigger(d, 1) || RT.auto(d))) {}
        if (!RT.curSrc()) { d._tv = RT.ser(d); d._tc = RT.selOff(d)[0]; }
      }
      if (!RT.curSrc()) RT.hist(d, t, data); RT.srcPrev(); RT.tip(data && !RT.curSrc() ? d : null);
    });
    d.addEventListener('keydown', e => {
      if (e.target !== d) return;
      const mod = MOD(e); const k = e.key;
      const eat = () => { e.preventDefault(); e.stopPropagation(); };
      { const sp = RT.curSrc(); if (sp && RT.srcKey(d, sp, e)) { eat(); return; } if (sp) return; }
      if (k === 'Tab' && !mod && !e.altKey && !e.shiftKey && !(state.ac && document.body.contains(state.ac.el)) && (RT.trigger(d, 0) || RT.takeTip())) { eat(); return; }
      if (k === 'Escape' && RT._tip && RT._tip.d === d) { const t = RT._tip; RT.reject(t.line.slice(Math.max(0, t.h.from - 12), t.h.from), t.line.slice(t.h.from, t.h.to)); RT.tip(null); eat(); return; }
      if (k === 'Enter' && !mod && !e.isComposing) { RT.auto(d); RT.tip(null); }
      if (k === 'Backspace' && !mod && !e.altKey && !e.shiftKey && RT.unconv(d)) { eat(); return; }
      if (mod && !e.altKey && (k.toLowerCase() === 'z' || k.toLowerCase() === 'y')) { e.preventDefault(); e.stopPropagation(); const dir = k.toLowerCase() === 'y' || e.shiftKey ? 1 : -1;
        if (dir < 0 && RT.unconv(d)) return; const blk = d.closest('#blocks .blk'); if (dir < 0 && blk && state.lastAuto && revertAuto(blk.dataset.id)) return;
        // past the start (end) of this block's own typing history: carry on with the notes' undo (redo), as one stack
        if (!RT.undo(d, dir) && blk && state.editing === blk.dataset.id) { stopEdit(); if (dir < 0) undo(); else redo(); }
        return; }
      if (mod && e.shiftKey && k.toLowerCase() === 'e') { e.preventDefault(); e.stopPropagation(); RT.format(d, 'math'); return; }
      if (mod && !e.shiftKey && !e.altKey && (k === '.' || k === ',')) { e.preventDefault(); e.stopPropagation(); RT.format(d, k === '.' ? 'sup' : 'sub'); return; } // ⌘. superscript, ⌘, subscript (Google Docs)
      // typing a wrapping character over a selection wraps it: $ → math ($$ → displayed), * bold, _ italic, ` code, = highlight
      if (!mod && !e.altKey) {
        const s = getSelection();
        if (k === '$' && s.isCollapsed && d._wrapped && d._wrapped.atom && Date.now() - d._wrapped.t < 2500 && RT.near(d, -1) === d._wrapped.atom) {
          e.preventDefault(); e.stopPropagation(); const at = d._wrapped.atom; d._wrapped = null; RT.push(d); at.classList.add('disp'); at.innerHTML = km(at.dataset.tex, true); RT.fire(d); return;
        }
        if (s.rangeCount && !s.isCollapsed && d.contains(s.anchorNode) && '$*_`='.includes(k)) {
          e.preventDefault(); e.stopPropagation();
          if (k === '$') RT.format(d, 'wrapmath'); else RT.format(d, { '*': 'bold', '_': 'italic', '`': 'code', '=': 'hl' }[k]);
          return;
        }
      }
      if (e.shiftKey || mod || e.altKey) return;
      if (k === 'Backspace' || k === 'ArrowLeft') { const a = RT.near(d, -1); if (a) { e.preventDefault(); e.stopPropagation(); RT.openAtom(a, { at: 'end' }); return; } }
      if (k === 'Delete' || k === 'ArrowRight') { const a = RT.near(d, 1); if (a) { e.preventDefault(); e.stopPropagation(); RT.openAtom(a, { at: 'start' }); return; } }
      if (k === 'Backspace') { const s = getSelection(); if (s.isCollapsed && s.focusNode.nodeType === 3 && s.focusOffset > 0 && s.focusNode.data[s.focusOffset - 1] === ZW) { const n = s.focusNode; let o = s.focusOffset; while (o > 0 && n.data[o - 1] === ZW) { n.data = n.data.slice(0, o - 1) + n.data.slice(o); o--; } const r = document.createRange(); r.setStart(n, o); r.collapse(true); s.removeAllRanges(); s.addRange(r); } }
    });
    // a drag that starts in the words and ends inside a formula: the browser stops the selection at the formula's edge; carry it on to
    // the point under the mouse, so only the part of the formula you dragged over is selected (and copied)
    d.addEventListener('mousedown', e => {
      if (e.button !== 0 || (e.target.closest && e.target.closest('.matom'))) return;
      let last = null; const into = () => { if (!last) return; const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(last.x, last.y) : null; if (!cr) return; const el = cr.startContainer.nodeType === 1 ? cr.startContainer : cr.startContainer.parentElement; const at = el && el.closest('.matom'); if (!at || !d.contains(at)) return; const s = getSelection(); if (!s.rangeCount) return; try { s.extend(cr.startContainer, cr.startOffset); } catch (x) {} };
      const mv = (ev) => { if (!(ev.buttons & 1)) return; last = { x: ev.clientX, y: ev.clientY }; requestAnimationFrame(into); };
      const up = () => { removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); setTimeout(into, 0); };
      addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
    });
    d.addEventListener('mousedown', e => {
      const a = e.target.closest && e.target.closest('.matom'); if (!a || !d.contains(a)) return;
      e.preventDefault(); if (e.button !== 0) return;
      // Nov 10: a click opens the formula; a DRAG that starts on it selects (the whole formula plus whatever you drag over), so a
      // formula that wraps onto the next line can be copied with the text around it
      const x0 = e.clientX, y0 = e.clientY; let drag = false;
      const at = (x, y, fwd) => { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null; if (!cr || !d.contains(cr.startContainer)) return null;
        const inA = cr.startContainer.nodeType === 1 ? cr.startContainer.closest('.matom') : cr.startContainer.parentElement && cr.startContainer.parentElement.closest('.matom');
        if (inA) { const r = document.createRange(); if (fwd) r.setStartAfter(inA); else r.setStartBefore(inA); return r; } return cr; };
      const mv = (ev) => {
        if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        if (!drag) { drag = true; d.focus({ preventScroll: true }); }
        const p0 = document.caretRangeFromPoint ? document.caretRangeFromPoint(x0, y0) : null; const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(ev.clientX, ev.clientY) : null;
        if (!cr || !d.contains(cr.startContainer)) return;
        const an = p0 && a.contains(p0.startContainer) ? p0 : (() => { const q = document.createRange(); q.setStartBefore(a); return q; })(); // only what you drag over is selected
        try { getSelection().setBaseAndExtent(an.startContainer, an.startOffset, cr.startContainer, cr.startOffset); } catch (x) {}
      };
      const up = () => { removeEventListener('mousemove', mv, true); removeEventListener('mouseup', up, true); if (!drag) RT.openAtom(a, { x: x0, y: y0 }); };
      addEventListener('mousemove', mv, true); addEventListener('mouseup', up, true);
    });
    d.addEventListener('paste', e => {
      const cd = e.clipboardData; if (!cd) return; if ([...cd.items].some(i => i.type.startsWith('image/'))) return;
      const t = cd.getData('text/plain'); if (t == null) return; e.preventDefault(); e.stopPropagation();
      { const cbs = clipBlocks(cd); if (cbs && pasteBlocksInto(d, cbs)) return; } // copied blocks: paste them as blocks (one text block pastes inline, formatting kept)
      const mk = RT.clipMarkup(cd); RT.insert(d, mk != null ? mk : t.replace(/\r/g, ''));
    });
    const onCopy = (e, cut) => {
      const s = getSelection(); if (!s.rangeCount || s.isCollapsed || !e.clipboardData) return; const r = s.getRangeAt(0);
      if (!d.contains(r.commonAncestorContainer)) return;
      let mk = '', plain = ''; try { mk = RT.selMarkup(d, r); plain = kmacPlain(RT.selPlain(r)); } catch (err) { return; }
      const box = document.createElement('div'); box.appendChild(r.cloneContents());
      e.preventDefault(); e.clipboardData.setData('text/plain', plain); e.clipboardData.setData('text/html', '<span data-nbrt="' + encodeURIComponent(mk) + '"></span>' + box.innerHTML);
      RT._clip = { plain, markup: mk };
      if (cut) RT.insert(d, '');
    };
    d.addEventListener('copy', e => onCopy(e, false)); d.addEventListener('cut', e => onCopy(e, true));
    d.addEventListener('drop', e => { if (e.dataTransfer && [...e.dataTransfer.types].includes('text/plain')) { e.preventDefault(); } });
  }
};

// ---------------------------------------------------------------- photos & sketches → typed notes, clean diagrams, review asides
const BLOCK_SCHEMA = 'Blocks use: {"type":"p","text":"…"} paragraphs (plain words; math inside $...$ as LaTeX; "- " lines for lists; *bold*), {"type":"h2","text":"…"} section headings and {"type":"h3","text":"…"} subsections, {"type":"math","text":"<LaTeX of one displayed equation, no $; \\\\begin{aligned}…\\\\end{aligned} for a multi-line derivation>"}, {"type":"box","kind":"def|thm|prop|lem|cor|claim|proof|ex|pencil|prob|sol|rmk|intu|motiv|warn|fix|sum","title":"short name or empty","text":"…"} (pencil = exercise, prob/sol = problem and its solution, sum = summary, fix = correction), {"type":"table","rows":[["h1","h2"],["a","b"]]}. Matrices: \\\\begin{bmatrix}…\\\\end{bmatrix}. This is JSON: write every LaTeX backslash doubled ("$\\\\frac{a}{b}$", "\\\\theta"), and newlines inside text as \\n.';
const DIAGRAM_SCHEMA = 'A diagram is {"type":"diagram","height":H,"shapes":[…]} on a canvas 1000 units wide and H units tall (H ≤ 900). Shapes: {"id":"s1","type":"rect|ellipse|diamond|text","x":…,"y":…,"w":…,"h":…,"text":"label"}; connectors {"type":"arrow|line","from":"s1","to":"s2"} or with coordinates {"type":"arrow","x1":…,"y1":…,"x2":…,"y2":…}, optional "text" (label at the middle), "both":true for a double arrow, "dashed":true; curves / plots / axes as {"type":"path","points":[[x,y],…]}; optional "color" from #1B2430 #2F5D8A #B3261E #2E7D32 #7A3E9D #B86E00. Labels are plain words with math in $...$; text is about 22 units tall, so give boxes room (≈12 units per character, at least 50 tall).';
// LaTeX in JSON (T09): Claude often writes single backslashes ("\frac", "\theta"), which JSON reads as \f, \t … or rejects.
// jsonRepair doubles a backslash that starts a LaTeX command (inside $…$ any letter run of ≥ 2; elsewhere the known commands
// that begin with a JSON escape letter), doubles any other invalid escape, escapes raw newlines in strings, drops trailing commas,
// and, for a reply cut short, keeps every complete block (up to the last complete "}" in the blocks array) and closes the JSON.
const JSON_TEXCMD = new Set(('beta bar binom big bigl bigr bigg biggl biggr Big bmatrix begin bf boldsymbol bm bullet backslash bigcup bigcap bigvee bigwedge bot boxed bmod bigoplus bigotimes because breve bf ' +
  'frac forall flat frown fbox footnotesize ' +
  'nabla neq ne nu not notin ni neg nmid newline nleq ngeq nsubseteq nolimits natural nearrow nwarrow nparallel nexists nonumber ' +
  'right rho rangle rightarrow rightharpoonup rceil rfloor rbrace rvert rVert rm rbrack ' +
  'theta tau times to text textbf textit textrm textsf texttt textstyle tfrac tilde top triangle triangleq triangledown tanh tan therefore tag tt textnormal ' +
  'underline underbrace underset uparrow upsilon cup').split(' '));
function jsonRepair(t) {
  let o = '', inS = false, math = false; const stack = []; let cut = -1, cutStack = null;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (inS) {
      if (c === '\\') {
        const nx = t[i + 1] || ''; const run = (t.slice(i + 1).match(/^[A-Za-z]+/) || [''])[0];
        if (nx === '\\') { o += '\\\\'; i++; continue; }
        if (nx === '"') { // \" ends a LaTeX-free quote — but \"{o} is rare; keep
          o += '\\"'; i++; continue; }
        if (nx === 'u' && /^[0-9a-fA-F]{4}/.test(t.slice(i + 2, i + 6)) && !(math && run.length >= 2 && !/^u[0-9a-fA-F]{4}$/.test(run.slice(0, 5)))) { o += '\\u'; i++; continue; }
        const tex = run.length >= 2 && (math || JSON_TEXCMD.has(run));
        if (!tex && 'bfnrt/'.includes(nx) && nx) { o += '\\' + nx; i++; continue; }
        o += '\\\\'; continue; // LaTeX command or an invalid escape (\{ \, \; \| \$ …): keep the backslash itself
      }
      if (c === '"') { inS = false; o += c; continue; }
      if (c === '$') { if (t[i + 1] === '$') { o += '$$'; i++; } else o += c; math = !math; continue; }
      if (c === '\n') { o += '\\n'; continue; } if (c === '\r') continue; if (c === '\t') { o += '\\t'; continue; }
      o += c; continue;
    }
    if (c === '"') { inS = true; math = false; o += c; continue; }
    if (c === '{' || c === '[') { stack.push(c); o += c; continue; }
    if (c === '}' || c === ']') { o = o.replace(/,\s*$/, ''); stack.pop(); o += c; if (c === '}' && stack.length >= 1 && stack[stack.length - 1] === '[') { cut = o.length; cutStack = stack.slice(); } continue; }
    o += c;
  }
  if (!inS && !stack.length) return { text: o, partial: false };
  if (cut < 0) return { text: o, partial: true, broken: true };
  let s = o.slice(0, cut); for (let k = cutStack.length - 1; k >= 0; k--) s += cutStack[k] === '[' ? ']' : '}';
  return { text: s, partial: true };
}
function parseJSONReply(t) {
  t = String(t || '').replace(/^[\s\S]*?```(?:json)?\s*(?=[{\[])/, '').replace(/\s*```[\s\S]*$/, '');
  const a = t.indexOf('{'); if (a < 0) throw { message: 'no JSON in the reply', parse: 1 };
  const z = t.lastIndexOf('}'); const body = t.slice(a);
  const fx = jsonRepair(z > a ? t.slice(a, z + 1) : body); let v;
  try { v = JSON.parse(fx.text); } catch (e) { v = null; }
  if (!v || (fx.partial && z > a)) { const fx2 = jsonRepair(body); try { const v2 = JSON.parse(fx2.text); if (!v || (v2.blocks || []).length > (v.blocks || []).length) { v = v2; fx.partial = fx2.partial; } } catch (e) {} }
  if (!v || typeof v !== 'object') throw { message: 'the reply was not valid JSON', parse: 1 };
  if (fx.partial) Object.defineProperty(v, '_partial', { value: true });
  return v;
}
// Claude's chat-style markup → note syntax: \(…\) → $…$, \[…\] → $ … $ (displayed), "### Heading" lines → a bold line.
// (**bold** is read by parseInline itself.) Use it wherever a Claude reply is rendered or saved.
function normClaude(t) {
  t = String(t == null ? '' : t); if (!/\\[(\[]|^\s{0,3}#{1,6}\s/m.test(t)) return t;
  const parts = t.split(/(```[\s\S]*?```|`[^`\n]*`)/); // leave code alone
  return parts.map((x, k) => k % 2 ? x : x
    .replace(/(^|[^\\])\\\[([\s\S]+?)\\\]/g, (m, a, b) => a + '$ ' + b.replace(/\s*\n\s*/g, ' ').trim() + ' $')
    .replace(/(^|[^\\])\\\(([\s\S]+?)\\\)/g, (m, a, b) => a + '$' + b.replace(/\s*\n\s*/g, ' ').trim() + '$')
    .replace(/^[ \t]{0,3}#{1,6}[ \t]+(.+?)[ \t#]*$/gm, (m, h) => /^\*.*\*$/.test(h) ? h : '*' + h.replace(/\*\*/g, '') + '*')).join('');
}
window.normClaude = normClaude;
function inkFromDiagram(d) {
  const H = Math.max(160, Math.min(1200, +d.height || 420)); const ink = { w: 1000, h: H, bg: 'plain', strokes: [], shapes: [] }; const ids = {};
  const col = (c) => INK_COLORS.includes(c) ? c : '#1B2430'; const num = (v, dflt) => isFinite(+v) ? +v : dflt;
  for (const s of d.shapes || []) if (s && BOXY.has(s.type)) { const id = uid('s'); if (s.id) ids[s.id] = id; ink.shapes.push({ id, t: s.type, x: num(s.x, 40), y: num(s.y, 40), w: Math.max(30, num(s.w, 160)), h: s.type === 'text' ? 0 : Math.max(24, num(s.h, 70)), c: col(s.color), sw: 3, txt: s.text || '' }); }
  for (const s of d.shapes || []) {
    if (!s) continue;
    if (LINEY.has(s.type)) { const o = { id: uid('s'), t: s.type, c: col(s.color), sw: 3, x1: num(s.x1, 0), y1: num(s.y1, 0), x2: num(s.x2, 100), y2: num(s.y2, 0) }; if (s.from && ids[s.from]) o.a1 = ids[s.from]; if (s.to && ids[s.to]) o.a2 = ids[s.to]; if (s.text) o.txt = s.text; if (s.both) o.both = 1; if (s.dashed) o.dash = 1; ink.shapes.push(o); }
    if (s.type === 'path' && Array.isArray(s.points) && s.points.length > 1) { const p = []; for (const q of s.points) if (Array.isArray(q)) p.push(Math.round(num(q[0], 0)), Math.round(num(q[1], 0)), 50); const st = { t: 'pen', c: col(s.color), w: 2.6 }; setPts(st, p); ink.strokes.push(st); }
  }
  return ink;
}
function normBlocks(arr, extra) {
  const out = [];
  for (const x of arr || []) {
    if (!x || !x.type) continue;
    if (x.type === 'diagram') { out.push(Object.assign({ type: 'ink', ink: x.shapes ? inkFromDiagram(x) : null, bbox: x.bbox, cap: x.caption || '' }, extra || {})); continue; }
    if (x.type === 'code') { out.push(Object.assign({ type: 'code', text: String(x.text || '').replace(/^\n+|\s+$/g, ''), lang: String(x.lang || 'text').toLowerCase().replace(/[^a-z0-9+#]/g, '') || 'text' }, extra || {})); continue; }
    const t = ['p', 'h1', 'h2', 'h3', 'math', 'box', 'table'].includes(x.type) ? x.type : 'p'; const o = Object.assign({ type: t, text: t === 'math' ? String(x.text || '').trim().replace(/^\$\$?\s*([\s\S]*?)\s*\$\$?$/, '$1').replace(/^\\\[\s*([\s\S]*?)\s*\\\]$/, '$1') : normClaude(String(x.text || '')) }, extra || {});
    if (/^h[123]$/.test(t)) o.text = o.text.replace(/^\*+|\*+$/g, '');
    if (t === 'box') { o.kind = KINDS[x.kind] ? x.kind : ({ definition: 'def', theorem: 'thm', proposition: 'prop', lemma: 'lem', corollary: 'cor', example: 'ex', exercise: 'pencil', 'try it myself': 'pencil', try: 'pencil', question: 'ask', warning: 'warn', motivation: 'motiv', claim: 'claim', remark: 'rmk', problem: 'prob', solution: 'sol', summary: 'sum', correction: 'fix', intuition: 'intu' })[String(x.kind || '').toLowerCase()] || 'rmk'; if (x.title) o.title = normClaude(String(x.title)); }
    if (t === 'table') { o.rows = Array.isArray(x.rows) ? x.rows.map(r => (Array.isArray(r) ? r : [r]).map(String)) : [['']]; delete o.text; }
    // their margin notes from handwriting, typed up as comments on this block (with Claude's reply when there is one)
    if (Array.isArray(x.notes)) { const cs = x.notes.filter(n => n && (n.note || n.text)).map(n => { const c = { id: uid('c'), quote: normClaude(String(n.on || '')).slice(0, 4000), text: normClaude(String(n.note || n.text || '')), who: 'me', created: now() }; const ans = String(n.answer || '').trim(); if (ans) c.replies = [{ id: uid('r'), who: 'claude', text: normClaude(ans), t: now() }]; return c; }); if (cs.length) o.comments = cs; }
    out.push(o);
  }
  return joinSpecs(out);
}
// new blocks (Claude's notes, imports, pasted blocks): neighbouring plain paragraphs become one text block
function joinSpecs(list) {
  const out = [];
  for (const x of list || []) {
    const prev = out[out.length - 1];
    const plain = (y) => y && y.type === 'p' && !(y.marks && Object.keys(y.marks).length) && !y.texPre;
    if (plain(prev) && plain(x) && JSON.stringify(prev.aside || null) === JSON.stringify(x.aside || null)) {
      const t = String(x.text || '').trim(); if (t) prev.text = (String(prev.text || '').replace(/\s+$/, '') ? String(prev.text).replace(/\s+$/, '') + '\n\n' : '') + String(x.text).replace(/\s+$/, '');
      if (x.comments && x.comments.length) prev.comments = (prev.comments || []).concat(x.comments);
      delete prev.tex; delete prev.texPart; delete prev.texSig; continue;
    }
    out.push(Object.assign({}, x));
  }
  return out;
}
function protoHtml(list) { return list.map(x => { if (x.type === 'ink') return x.ink ? '<div class="cb view"><div class="drawbox prev" data-proto="1"><canvas></canvas><svg class="dsvg" xmlns="http://www.w3.org/2000/svg"></svg></div></div>' : x.crop ? '<div class="cb view"><img src="' + esc(x.crop) + '" style="max-width:100%"></div>' : '<div class="cb hint">[diagram]</div>'; return '<div class="cb view">' + viewHtml(Object.assign({ id: 'tmp' }, x)) + '</div>'; }).join(''); }
function paintProtos(host, list) { const boxes = host.querySelectorAll('.drawbox[data-proto]'); let k = 0; for (const x of list) if (x.type === 'ink' && x.ink) { const bx = boxes[k++]; if (bx) Ink.paint(bx, x.ink); } }
// several blocks after `afterId` as one undoable step
function insertBlocksAfter(afterId, list, label) {
  const made = []; let after = afterId; list = joinSpecs(list);
  for (const x of list) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); delete nb.bbox; delete nb.crop; delete nb.cap; if (nb.type === 'ink') { nb.ink = Object.assign(nb.ink || {}, x.cap ? { cap: x.cap } : {}); } nb.pos = posAfter(after); state.blocks.set(nb.id, nb); sortOrder(); Store.saveBlock(state.docId, nb, 0); made.push(nb.id); after = nb.id; }
  const before = {}; made.forEach(id => before[id] = null); record(label || 'add', before, made); renderAll(); return made;
}
async function blobOfBlock(b) { return b.type === 'ink' || b.type === 'page' ? await Ink.png(Ink.data(b), 1.4) : await (await fetch(imgSrc(b.img))).blob(); }
async function cropBlob(blob, bb) {
  const bmp = await createImageBitmap(blob); const W = bmp.width, H = bmp.height;
  const x0 = Math.max(0, Math.min(1, bb[0])) * W, y0 = Math.max(0, Math.min(1, bb[1])) * H, x1 = Math.max(0, Math.min(1, bb[2])) * W, y1 = Math.max(0, Math.min(1, bb[3])) * H;
  const c = document.createElement('canvas'); c.width = Math.max(10, x1 - x0); c.height = Math.max(10, y1 - y0); c.getContext('2d').drawImage(bmp, x0, y0, x1 - x0, y1 - y0, 0, 0, c.width, c.height);
  return await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
}
// image or sketch block: transcribe | diagram | explain
// handwriting → typed text: by default Claude works like a careful TA — transcribes faithfully, then fixes real mistakes and marks
// every change where it is; "Correct mistakes" off gives a word-for-word transcription (the choice is remembered)
// three ways (user, Nov 13: "clean up my notes and answer my questions and show me how to do the pencil problems", like the
// "organize my handwritten notes into an amazing PDF" chats): 'study' (default) = clean, organized, corrected notes with their questions
// answered and their try-it problems worked; 'fix' = faithful transcription with marked corrections; 'exact' = word for word
function inkMode() { const m = lsGet('nb.inkMode'); return m === 'study' || m === 'fix' || m === 'exact' ? m : (lsGet('nb.inkFix') === '0' ? 'exact' : 'study'); }
function setInkMode(m) { lsSet('nb.inkMode', m); lsSet('nb.inkFix', m === 'exact' ? '0' : '1'); }
function inkFixPref() { return inkMode() !== 'exact'; }
const INK_MODES = [['study', 'Clean up, fix & explain', 'organized study notes: fixes mistakes, fills gaps, answers your questions, works your ✎ problems'], ['fix', 'Type it out, mark fixes', 'keeps your wording; Claude fixes slips and marks each change'], ['exact', 'Word for word', 'exact transcription, no corrections']];
// sample() failures (runtime contract 0.2.96): pictures refused → `images_unavailable` / `image_rejected` (older hosts: `bad_request`);
// codes after which a long run must stop (asking again won't help now); viewer-facing words for each
const noImgErr = e => !!(e && /^(images_unavailable|image_rejected|bad_request)$/.test(e.code));
const SAMPLE_STOP = new Set(['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed', 'session_expired', 'rate_limited', 'prompt_too_large', 'invalid_request', 'transform_error', 'queue_overflow']);
function cvErr(e) {
  const c = e && e.code;
  return c === 'images_unavailable' || c === 'bad_request' ? 'this view can’t send pictures to Claude' : c === 'image_rejected' ? 'Claude couldn’t take the picture (too large or unreadable)'
    : c === 'session_expired' ? 'your session expired — sign in again' : c === 'sampling_disabled' ? 'Claude isn’t available for this account' : c === 'rate_limited' ? 'you’ve hit Claude’s usage limit for now — wait a bit'
    : c === 'refused' ? 'Claude declined this page' : c === 'empty_completion' ? 'Claude’s answer came back empty' : c === 'prompt_too_large' ? 'too much to send at once'
    : c ? sampleErr(e).replace(/\.$/, '').replace(/^(?!Claude)./, x => x.toLowerCase()) : 'Claude’s answer didn’t come back in a usable form';
}
const cap1 = t => t ? t[0].toUpperCase() + t.slice(1) : t;
// the 1–2 blocks just before `id`, as context for typing up a sketch (continuity of notation and of an unfinished derivation)
function prevBlocksText(id, n, incl) { // incl: start with `id` itself (text goes after it)
  const i = state.order.indexOf(id); const out = []; if (i < 0) return '';
  for (let k = incl ? i : i - 1; k >= 0 && out.length < (n || 2); k--) { const p = state.blocks.get(state.order[k]); if (!p || p.type === 'page' || p.type === 'ink' || p.type === 'image') continue; const t = blockPlain(p).trim(); if (t) out.unshift(t.slice(0, 1200)); }
  return out.length ? '\nThe notes just before it (for continuity of notation and of any unfinished sentence or derivation; don\'t repeat them):\n<<<\n' + out.join('\n') + '\n>>>' : '';
}
// the notebook's block types and box kinds (KINDS / TYPES), for typing up handwriting: which one to use for what
const INK_KINDS = 'Lay the notes out with the notebook\'s own block types, in reading order:\n' +
  '- {"type":"h1"} only for the title of a whole lecture or topic; {"type":"h2"} sections; {"type":"h3"} subsections.\n' +
  '- {"type":"p"} ordinary text. Lists live inside its text: "- " bullet lines, "1. " numbered steps, "☐ " to-do lines; indent a sub-item by two spaces.\n' +
  '- {"type":"math"} one displayed equation, or one multi-line derivation with \\begin{aligned}…\\end{aligned}.\n' +
  '- {"type":"table","rows":[[…],[…]]} anything written in rows and columns (first row = headers).\n' +
  '- {"type":"code","lang":"python|c|r|…","text":"…"} program code or pseudocode, verbatim, with its indentation (newlines as \\n).\n' +
  '- {"type":"box","kind":K,"title":"…","text":"…"} for these, with K:\n' +
  '  def = a definition ("Def", "we say … if", a term being introduced with :=); title = the term.\n' +
  '  thm / prop / lem / cor = a theorem / proposition / lemma / corollary, as the student labels it (an unlabelled main result → thm); title = its name, if any.\n' +
  '  claim = a claim stated inside an argument and then justified.\n' +
  '  proof = a proof ("Pf", ending in □ or QED); right after the statement it proves.\n' +
  '  ex = a worked example.\n' +
  '  pencil = "Try it myself": something the student marked to work out themselves (a ✎ / pencil sign, "pencil problem", "try", "exercise", "check this yourself", "do this"); the box holds the task (whether a worked solution follows depends on the rules above).\n' +
  '  prob / sol = a problem (homework, exam, practice question) and its solution.\n' +
  '  rmk = a remark that stands on its own; a short aside about one line belongs in that line\'s text instead.\n' +
  '  intu = intuition, a picture, "why it makes sense".\n' +
  '  motiv = why the next idea is needed.\n' +
  '  warn = a warning or common mistake ("careful", "!!", "don\'t confuse").\n' +
  '  ask = a question the student wrote for the teacher or to look up later ("??", "ask", "why?").\n' +
  '  sum = a summary or recap ("key points", "tl;dr").\n' +
  '  fix = only for explaining a correction (see the correction rules).\n' +
  'Use a box only for what the student wrote as that kind of thing; plain prose stays a "p".';
function inkTranscribeRules(fix, plain) {
  if (fix === 'study') return inkStudyRules(plain);
  if (fix === 'fix') fix = true; else if (fix === 'exact') fix = false;
  const ink = '\nSide notes are part of their notes, not separate items: writing in the margins, in a different colour, in a bubble or joined by an arrow goes into the main text where it belongs — into the sentence, step, list or box its arrow or position points at (as a clause, a sentence right after it, or the box kind that fits it). Never label anything "margin note", "side note", "aside" or "(in the margin)", and never write it as a "> " quote line.';
  if (!fix) return 'Transcribe exactly what is written: keep their wording, order, notation and any mistakes — do not correct, add, complete or solve anything. Unreadable bits: [?].' + ink;
  return 'Work like a careful TA, not just a transcriber:\n' +
    '1. Transcribe faithfully — keep the student\'s wording, order, notation, structure and level of detail.' + ink + '\n' +
    '2. Then check the content. Presume the lecture itself is right: a convention or notation that differs from the one you would use (a different parametrization, sign or normalization convention, index order) is NOT a mistake — at most flag it with ⟦check: …⟧. Wherever something is really wrong — a misread or mis-written symbol, a wrong sign, index, subscript, exponent, bound or constant, an algebra/arithmetic slip, a step that does not follow, or a false statement — write it right there as ⟦fix: what they wrote ⟶ the correct version⟧ (just the changed part; both sides may hold $…$ math). A marker never goes inside $…$: put the whole formula on both sides, e.g. ⟦fix: $\\sum_{i=0}^n x_i$ ⟶ $\\sum_{i=1}^n x_i$⟧' + (plain ? '' : ', and for a displayed equation use a "p" block holding ⟦fix: $$…$$ ⟶ $$…$$⟧') + '.' +
    (plain ? ' If a correction needs a reason, add one short line "Note: …" right after it.' : ' If a correction needs a reason, put right after that block a {"type":"box","kind":"fix","title":"Correction","text":"…"} box (one or two sentences: what was wrong and why).') + '\n' +
    '3. Fill in a skipped step only when the argument is wrong or can\'t be followed without it; write it as ⟦added: the step⟧.\n' +
    '4. Don\'t touch correct work, wording or notation, and don\'t add new material. If you can\'t tell a slip from hard-to-read handwriting, keep their version and put ⟦check: what is unclear⟧ right after it. Unreadable bits: [?].';
}
function inkStudyRules(plain) {
  // the style of the handout user liked (a lecture-notes handout organized from handwriting): the main text is already correct;
  // red Correction boxes say what the notes had wrong; blue boxes answer the questions the student wrote; green Pencil-problem boxes hold the task + worked solution
  const box = (k, t) => plain ? 'a paragraph starting "' + t + '"' : 'a {"type":"box","kind":"' + k + '"} box';
  return 'Make these into the clean, well-organized study handout the student would want to learn and revise from — NOT a word-for-word transcription. Work like an excellent TA rewriting a student\'s lecture notes into polished notes:\n' +
    '1. Organize and clean up. Keep all of their content and the lecture\'s notation and order of ideas, but write it as clear, complete sentences and well-structured blocks: proper headings, each definition/theorem/proof/example in its own box of the right kind, derivations as aligned math with one step per line, short bold lead-ins ("*Weibull:* …") for named examples. Turn their abbreviations, arrows and fragments ("⇒", "s.t.", "wts", half-finished lines) into readable statements. Never write the words "margin note", "side note" or "(in the margin)" in the main text.\n' +
    '   Their margin notes and side remarks (in the margins, another colour, bubbles, joined by arrows) go where they belong, in whichever way fits each one best:\n' +
    '   (a) it adds to the content (an extra condition, a step, a reminder) → weave it into the main text at the spot it points to;\n' +
    '   (b) it is a question or doubt → answer it in a box right there (see 4);\n' +
    '   (c) it is a small aside about one specific line → attach it to that block as a margin comment by adding to the block a field "notes":[{"on":"the few words of the block it refers to","note":"what the student wrote, cleaned up","answer":"your short reply (verdict first, ≤3 sentences) or \"\" if none is needed"}].\n' +
    '2. Fix it. Presume the lecture is right (a different convention is not a mistake). The main text must always be CORRECT: write the right statement there. For each real mathematical mistake in their notes (misread or wrong symbol, sign, index, bound or constant; algebra slip; a step that does not follow; a false or incomplete statement or definition, e.g. a missing hypothesis), put right after that block ' + (plain ? 'a paragraph starting "Correction."' : 'a {"type":"box","kind":"fix","title":"","text":"The notes wrote … . The correct statement is … , because … ."} box') + ' — one or two sentences saying what the notes had, what is right, and why (a counterexample when it helps). No correction boxes for wording or layout.\n' +
    '3. Fill gaps. Where a step is skipped, a proof is only sketched, or a statement is left unfinished, complete it in the main text (short, in the lecture\'s style).\n' +
    '4. Answer their questions. Every question the student wrote ("?", "??", "why?", "how?", "check …", a circled doubt) and every still-open question in the comment threads below: put ' + box('ask', 'Your question') + (plain ? '' : ' titled "Your question"') + ' right where it arose, whose text quotes their question briefly in quotes and then answers it directly and correctly — verdict or rule first, then the few steps that show it, in the notes\' notation.\n' +
    '5. Work their pencil problems. For every problem the student marked to do themselves (✎ / pencil sign, "pencil problem", "try", "exercise", "show that", "check this yourself"), write ONE ' + (plain ? 'paragraph starting "Pencil problem:"' : '{"type":"box","kind":"pencil"} box') + ' whose title is the task, stated precisely (e.g. "show $1/C \\sim C$"), and whose text is a complete, correct worked solution: the key idea first, then the steps, ending with the result (□ for a proof). Use their own partial attempt if the student started one, fixing it.\n' +
    '6. Don\'t pad: no introductions, no summaries of what you did, no new topics beyond what these notes need. Unreadable bits: [?].';
}
function inkFixCount(blocks) { let n = 0; for (const x of blocks || []) n += ((String((x && x.text) || '') + JSON.stringify((x && x.rows) || '')).match(/\u27E6\s*(?:fix|corrected)\s*:|\[corrected:/gi) || []).length; return n; }
// ✎ on a correction marker: keep Claude's version or go back to what was written (one undo step)
const CFX_RE = /\u27E6\s*(?:fix|corrected|added|add|check)\s*:[^\u27E7]*\u27E7|_\[(?:corrected|added|check)\b[\s\S]*?\]_/gi;
document.addEventListener('click', e => {
  const mk = e.target.closest && e.target.closest('.cfx .cfm'); if (!mk) return;
  const cf = mk.closest('.cfx'), blk = cf.closest('.blk[id^="b-"]'); if (!blk) return;
  const id = blk.id.slice(2), b = state.blocks.get(id); if (!b || typeof b.text !== 'string' || (state.editing === id)) return;
  e.preventDefault(); e.stopPropagation();
  const els = [...blk.querySelectorAll('.cfx')], toks = [...b.text.matchAll(CFX_RE)], k = els.indexOf(cf);
  if (toks.length !== els.length || !toks[k]) { toast('Edit the block to change this marker'); return; }
  const tk = toks[k], node = C.parseInline(tk[0])[0] || {};
  const put = (rep, label) => { change(label, [id], () => { b.text = b.text.slice(0, tk.index) + rep + b.text.slice(tk.index + tk[0].length); b.text = b.text.replace(/ {2,}/g, ' '); Store.saveBlock(state.docId, b, 0); }); const sl = blk.querySelector('.slot'); if (sl) { sl.dataset.sig = ''; sl.innerHTML = ''; } renderBlock(b); };
  const items = [];
  if (node.k === 'fix' && !node.legacy) { items.push({ html: '✓ Keep the correction', fn: () => put(node.nsrc || '', 'keep correction') }); if (node.old) items.push({ html: '↶ Use what I wrote<small>' + inlineHtml(node.old) + '</small>', fn: () => put(node.old, 'revert correction') }); }
  else if (node.k === 'add' && !node.legacy) { items.push({ html: '✓ Keep the added step', fn: () => put(node.nsrc || '', 'keep added step') }); items.push({ html: '✕ Remove it', fn: () => put('', 'remove added step') }); }
  else items.push({ html: '✓ Done — remove the marker', fn: () => put('', 'remove marker') });
  openMenu(mk, items);
}, true);
async function photoAI(id, mode) { // 'transcribe' or 'diagram'
  const b = state.blocks.get(id); if (!b) return;
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  let blob; try { blob = await blobOfBlock(b); } catch (e) { toast('Couldn’t read the image'); return; }
  const el = $('b-' + id); const slot = el.querySelector('.aislot');
  const title = { transcribe: 'Typed version', diagram: 'Clean diagram' }[mode];
  slot.innerHTML = '<div class="ai"><div class="aih">✦ ' + title + '<span class="grow"></span><button class="lnk muted" data-ai="close">Close</button></div><div class="aib"><span class="ph">' + (mode === 'diagram' ? 'Redrawing it…' : 'Reading it…') + '</span></div></div>';
  const body = slot.querySelector('.aib'); const m = state.docs.get(state.docId) || {};
  const ctx = 'Course: ' + (m.course || 'math/statistics') + '. Notes: ' + (m.title || '') + '.\n' + blockContext(b) + (mode === 'transcribe' ? prevBlocksText(id, 2) : '');
  const P = {
    transcribe: 'Turn this ' + (b.type === 'image' ? 'photo of a whiteboard / notes' : 'handwritten sketch') + ' into a student\'s typed lecture notes. Put math in $...$ (LaTeX). For a drawing or graph include {"type":"diagram","bbox":[x0,y0,x1,y1]} with the region as fractions of the image (0–1) and a short "caption".\n' + inkTranscribeRules(inkMode()) + '\n' + ctx + '\n\n' + INK_KINDS + '\n' + BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}',
    diagram: 'Redraw the diagram in this image as a clean, simple vector diagram for a student\'s notes (boxes, circles, arrows, labels, axes/curves). Keep the meaning and layout; drop smudges and stray marks.\n' + ctx + '\n\n' + DIAGRAM_SCHEMA + '\nReply with only JSON: {"type":"diagram","height":H,"caption":"one short caption","shapes":[…]}'
  };
  let out = null;
  try {
    const r = await sample(P[mode], mode === 'transcribe' ? aiModelOpts(aiModelPref(), { images: [blob] }) : { modelTier: 'default', images: [blob] });
    if (mode === 'diagram') { const d = parseJSONReply(r.text); out = normBlocks([Object.assign({ type: 'diagram' }, d)], b.aside ? { aside: { t: now(), by: 'claude' } } : {}); }
    else { out = normBlocks(parseJSONReply(r.text).blocks, b.aside ? { aside: { t: now() } } : {}); for (const x of out) if (x.type === 'ink' && x.bbox) { if (b.type === 'image') { try { const cb = await cropBlob(blob, x.bbox); x.crop = URL.createObjectURL(cb); x._blob = cb; } catch (e) {} } else x.ink = cropInk(Ink.data(b), x.bbox); } }
    if (!out.length) throw { code: 'empty' }; body.innerHTML = protoHtml(out); paintProtos(body, out); const nfix = mode === 'transcribe' ? inkFixCount(out) : 0; if (nfix) body.insertAdjacentHTML('afterbegin', '<p class="hint">' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ', each marked ✎. Click one to keep it or go back to what you wrote.</p>');
  } catch (e) { body.textContent = e && e.code && e.code !== 'empty' ? cap1(cvErr(e)) + '.' : 'Claude’s answer didn’t come back in a usable form — try again.'; return; }
  const row = document.createElement('div'); row.className = 'row';
  row.innerHTML = '<button class="btn go" data-ai="ins">Insert below' + (b.aside ? ' (as aside)' : '') + '</button>' + (mode === 'transcribe' ? '<button class="btn" data-ai="copy">Copy text</button>' : '');
  slot.querySelector('.ai').appendChild(row);
  slot.onclick = async (ev) => {
    const a = ev.target.closest('[data-ai]'); if (!a) return;
    if (a.dataset.ai === 'close') { slot.innerHTML = ''; return; }
    if (a.dataset.ai === 'copy') { copyText(out.map(x => x.text || '').join('\n\n'), 'Copied'); return; }
    if (a.dataset.ai === 'ins') {
      a.disabled = true; if (state.editing) stopEdit();
      const list = [];
      for (const x of out) { if (x.type === 'ink' && !x.ink && x._blob) { try { const st = await storeImage(x._blob); list.push({ type: 'image', img: Object.assign({ w: 60, cap: x.cap || '' }, st, { orig: st.asset || null }), aside: x.aside }); } catch (e) {} continue; } if (x.type === 'ink' && !x.ink) continue; list.push(x); }
      insertBlocksAfter(id, list, mode === 'diagram' ? 'add diagram' : 'add typed version'); slot.innerHTML = ''; toast(mode === 'diagram' ? 'Added the clean diagram below — click it to edit shapes and labels' : 'Added the typed version below', 'Undo', undo);
    }
  };
}
function cropInk(ink, bb) {
  const W = ink.w || 1000, H = ink.h || 420; const x0 = bb[0] * W, y0 = bb[1] * H, x1 = bb[2] * W, y1 = bb[3] * H; const pad = 12;
  const out = { w: Math.max(200, x1 - x0 + 2 * pad), h: Math.max(80, y1 - y0 + 2 * pad), bg: 'plain', strokes: [], shapes: [] };
  const dx = pad - x0, dy = pad - y0;
  for (const s of ink.strokes || []) { const b = Ink.bboxOf(s, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; const c = { t: s.t, c: s.c, w: s.w }; setPts(c, sPts(s).map((v, i) => i % 3 === 0 ? v + dx : i % 3 === 1 ? v + dy : v)); out.strokes.push(c); }
  const map = Ink.shapeMap(ink);
  for (const s of ink.shapes || []) { const b = Ink.bboxOf(s, ink); const cx = b.x + b.w / 2, cy = b.y + b.h / 2; if (cx < x0 || cx > x1 || cy < y0 || cy > y1) continue; const c = JSON.parse(JSON.stringify(s, (k, v) => k.startsWith('_') ? undefined : v)); if (BOXY.has(c.t)) { c.x += dx; c.y += dy; } else { const [a, e] = Ink.ends(s, map); c.x1 = a[0] + dx; c.y1 = a[1] + dy; c.x2 = e[0] + dx; c.y2 = e[1] + dy; } out.shapes.push(c); }
  const ids = new Set(out.shapes.map(s => s.id)); for (const s of out.shapes) { if (s.a1 && !ids.has(s.a1)) delete s.a1; if (s.a2 && !ids.has(s.a2)) delete s.a2; }
  return out;
}
// highlight part of the notes → add a whiteboard photo → Claude writes an aside with only what the board adds
function photoTarget() {
  let quote = '', ids = []; const sel = window.getSelection();
  const f = state.field && document.body.contains(state.field) ? state.field : null;
  if (state.editing) { ids = [state.editing]; if (f && (RT.is(f) || f.tagName === 'TEXTAREA') && f.selectionEnd > f.selectionStart) quote = f.value.slice(f.selectionStart, f.selectionEnd); }
  else if (sel && !sel.isCollapsed) { const n = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement); const blk = n && n.closest('.blk'); if (blk) { ids = [blk.dataset.id]; quote = selSource(sel.getRangeAt(0)); } }
  if (!ids.length && state.sel.size) ids = selIds();
  if (!quote) { const hl = []; for (const id of ids) { const b = state.blocks.get(id); if (b) { for (const n of C.collectInline((b.text || '') + '\n' + (b.title || ''), 'hl')) hl.push(C.inlText(n.v)); if (b.type === 'code') for (const m of codeMarks(b.text, b.hls)) hl.push(b.text.slice(m[0], m[1])); } } if (hl.length) quote = hl.join(' … '); }
  return { ids, quote: quote.trim() };
}
function photoAside(target) {
  target = target || photoTarget();
  if (!target.ids.length) { toast('First highlight the part of your notes the photo is about (or click its block), then add the photo'); return; }
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = () => { const files = [...inp.files].filter(x => x.type.startsWith('image/')); if (files.length) photoAsideRun(target, files); };
  inp.click();
}
async function photoAsideRun(target, files) {
  if (state.editing) stopEdit();
  const sample = await getSample();
  const blocks = target.ids.map(id => state.blocks.get(id)).filter(Boolean); const lastId = target.ids[target.ids.length - 1];
  const urls = files.map(f => URL.createObjectURL(f));
  const m = modal('<div class="pa"><div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>Whiteboard → aside</b><span class="hint">' + (target.quote ? 'about “' + esc(target.quote.slice(0, 90)) + (target.quote.length > 90 ? '…' : '') + '”' : 'about ' + esc(blocks.map(b => (state.nums[b.id] || {}).label || 'this block').join(', '))) + '</span></div>' +
    '<div class="cmp"><div><h4>Photo' + (files.length > 1 ? 's' : '') + '</h4>' + urls.map(u => '<img src="' + u + '" class="pathumb">').join('') + '</div><div><h4>What the board adds</h4><div class="after ph">' + (sample ? 'Claude is reading the board and comparing it with your notes…' : 'Claude isn’t available here — the photo will be added as an aside on its own.') + '</div></div></div>' +
    '<div style="display:flex;gap:8px;align-items:center;justify-content:flex-end;margin-top:10px"><label class="hint" style="margin-right:auto"><input type="checkbox" data-x="keep" checked> keep the photo in the aside</label><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="ok"' + (sample ? ' disabled' : '') + '>Add aside</button></div></div>');
  const stored = Promise.all(files.map(async f => { const bl = await normalizeImage(f); return { bl, st: await storeImage(bl) }; }));
  let out = [];
  if (sample) {
    const docM = state.docs.get(state.docId) || {};
    const notes = blocks.map(b => blockLatex(b, { comments: false, marks: false })).join('\n\n').slice(0, 6000);
    const prompt = 'A student is reviewing their lecture notes for ' + (docM.course || 'a math/statistics course') + ' and worked on a whiteboard (photo' + (files.length > 1 ? 's' : '') + ' attached).\n' +
      (target.quote ? 'The part of the notes they highlighted:\n"' + target.quote.slice(0, 1500) + '"\n\n' : '') + 'The notes around it (LaTeX):\n' + notes + '\n\nOther notes in this lecture, for context:\n' + docContextNear(lastId, 5000) + '\n\n' +
      'Write an ASIDE containing only what the board adds that is NOT already in the highlighted notes — extra derivation steps, a worked example, a picture and what it shows, a correction. Don\'t repeat what the notes already say; keep the student\'s notation; be faithful to the board (don\'t invent steps). If a drawing on the board matters, add one diagram block.\n\n' + BLOCK_SCHEMA + '\n' + DIAGRAM_SCHEMA + '\n\nReply with only JSON: {"summary":"one line: what the board adds","blocks":[…]}. If it adds nothing new, reply {"summary":"Nothing new: …","blocks":[]}.';
    try {
      const blobs = (await stored).map(x => x.bl);
      const r = await sample(prompt, { modelTier: 'default', images: blobs });
      const j = parseJSONReply(r.text); out = normBlocks(j.blocks, {});
      const af = m.querySelector('.after'); af.classList.remove('ph');
      af.innerHTML = '<p class="hint" style="margin:0 0 6px">' + esc(j.summary || '') + '</p>' + protoHtml(out); paintProtos(af, out);
    } catch (e) { const af = m.querySelector('.after'); af.textContent = cap1(cvErr(e)) + ' — you can still add the photo as an aside.'; }
    m.querySelector('[data-x="ok"]').disabled = false;
  }
  m.querySelector('[data-x="ok"]').onclick = async () => {
    const ok = m.querySelector('[data-x="ok"]'); ok.disabled = true; ok.textContent = 'Adding…';
    const keep = m.querySelector('[data-x="keep"]').checked; const t = now(); const list = [];
    if (keep || !out.length) { try { for (const x of await stored) list.push({ type: 'image', img: Object.assign({ w: 55, cap: 'Whiteboard, ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }, x.st, { orig: x.st.asset || null }) }); } catch (e) { toast('Couldn’t save the photo'); } }
    for (const x of out) list.push(x);
    list.forEach(x => x.aside = { t, by: 'photo' });
    if (target.quote && list.length) list[0].comments = [{ id: uid('c'), quote: target.quote.slice(0, 160), text: 'Whiteboard work on this', who: 'me', created: t }];
    m.remove(); urls.forEach(u => URL.revokeObjectURL(u));
    if (!list.length) return;
    insertBlocksAfter(lastId, list, 'add whiteboard aside'); toast('Added as an aside — “Main” view hides it; Merge puts it into the notes', 'Undo', undo);
  };
}

// ---------------------------------------------------------------- handwritten notes (stylus pages)
function isInkDoc(id) { const m = state.docs.get(id || state.docId); return !!(m && m.kind === 'ink'); }
function newPageBlock() { const m = state.docs.get(state.docId) || {}; return newBlock('page', { ink: { w: 850, h: 1100, bg: m.bg || 'lines', strokes: [], shapes: [] } }); }
function addPage(afterId, quiet) {
  const b = newPageBlock(); b.pos = posAfter(afterId || state.order[state.order.length - 1]); state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); record('add page', { [b.id]: null }, [b.id]); renderAll();
  if (!quiet) { const el = $('b-' + b.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  return b;
}
const TRASH_ICO = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.6 6.5v4.5M9.4 6.5v4.5"/></svg>';
// remove pages (undo brings them back); a handwritten note always keeps at least one page
function deletePages(ids) {
  const pages = ordered().filter(x => x.type === 'page'); ids = ids.filter(id => pages.some(p => p.id === id)); if (!ids.length) return;
  if (state.editing && ids.includes(state.editing)) stopEdit();
  const nums = ids.map(id => pages.findIndex(p => p.id === id) + 1).sort((a, b) => a - b); const all = ids.length >= pages.length;
  change(ids.length > 1 ? 'delete ' + ids.length + ' pages' : 'delete page', ids, () => {
    for (const id of ids) { state.blocks.delete(id); Store.deleteBlock(state.docId, id); if (Ink.ctl[id]) delete Ink.ctl[id]; }
    if (all) { const f = newPageBlock(); f.pos = 1024; state.blocks.set(f.id, f); Store.saveBlock(state.docId, f, 0); return [f.id]; }
  });
  sortOrder(); clearSel(); renderAll();
  toast((ids.length > 1 ? 'Deleted pages ' + rangeText(nums) : 'Deleted page ' + nums[0]) + (all ? ' — a blank page is left' : ''), 'Undo', undo);
}
function rangeText(nums) { const out = []; for (let i = 0; i < nums.length; i++) { let j = i; while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++; out.push(j > i ? nums[i] + '–' + nums[j] : String(nums[i])); i = j; } return out.join(', '); }
// the page you're looking at: the one covering the middle of the page area
function pageInView() {
  const pages = ordered().filter(x => x.type === 'page'); const vp = $('blocks'); if (!vp || !pages.length) return 0;
  const r = vp.getBoundingClientRect(); const my = r.top + Math.min(r.height, window.innerHeight - r.top) / 2; let best = 0, bd = Infinity;
  pages.forEach((p, i) => { const e = $('b-' + p.id); if (!e) return; const q = e.getBoundingClientRect(); const d = my < q.top ? q.top - my : my > q.bottom ? my - q.bottom : 0; if (d < bd) { bd = d; best = i; } });
  return best;
}
function deletePagesDialog() {
  const pages = ordered().filter(x => x.type === 'page'); if (!pages.length) return;
  const cur = pageInView() + 1;
  const m = modal('<div class="pdfx"><b>Delete pages</b><p class="hint" style="margin:4px 0 12px">You can undo this. Each page also has a bin under it (point at the page number).</p>' +
    '<label class="pxr"><span>Pages</span><input data-p="range" value="' + cur + '" placeholder="e.g. 3, 5-8"><small class="hint">of ' + pages.length + '</small></label>' +
    '<div class="pxst hint"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button><button class="btn warn" data-p="go">Delete</button></div></div>');
  const inp = m.querySelector('[data-p="range"]'); setTimeout(() => { inp.focus(); inp.select(); }, 0);
  const st = m.querySelector('.pxst');
  const ids = () => { const v = inp.value.trim(); if (!v || /^all$/i.test(v)) return v ? pages.map(p => p.id) : []; return parseRange(v, pages.length).map(i => pages[i].id); };
  const show = () => { const n = ids().length; st.textContent = n ? (n === 1 ? '1 page' : n + ' pages') + ' will be deleted' + (n >= pages.length ? ' (a blank page is left)' : '') : 'Type page numbers, e.g. 2 or 4-7'; };
  inp.addEventListener('input', show); show();
  const go = () => { const x = ids(); if (!x.length) { show(); return; } m.remove(); deletePages(x); };
  m.querySelector('[data-p="go"]').addEventListener('click', go);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
}
// under each page: + adds a page after it, the bin deletes it
$('blocks').addEventListener('click', e => {
  const btn = e.target.closest('.pgb'); if (!btn) return; e.preventDefault(); e.stopPropagation();
  const el = btn.closest('.blk'); const id = el && el.dataset.id; if (!id) return;
  if (btn.dataset.pg === 'del') deletePages([id]); else { const nb = addPage(id, true); const ne = $('b-' + nb.id); if (ne) ne.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
}, true);
$('blocks').addEventListener('mousedown', e => { if (e.target.closest('.pgb')) { e.preventDefault(); e.stopPropagation(); } }, true);
function renderPage(el, b) {
  const slot = el.querySelector('.slot'); const pages = ordered().filter(x => x.type === 'page'); const i = pages.indexOf(b);
  if (!slot.querySelector('.drawbox')) {
    slot.innerHTML = Ink.boxHtml(b, 'page edit') + '<div class="pgno"><span class="pgn">' + (i + 1) + '</span><span class="pgact"><button type="button" class="pgb" data-pg="add" title="Add a blank page after this one" aria-label="Add a page after page ' + (i + 1) + '">＋</button><button type="button" class="pgb del" data-pg="del" title="Delete this page (you can undo)" aria-label="Delete page ' + (i + 1) + '">' + TRASH_ICO + '</button></span></div>';
    const c = Ink.wire(el, b.id, 'page'); Ink.watchVis(slot.querySelector('.drawbox'));
    if (c) c.onStroke = (bb) => { const pages = ordered().filter(x => x.type === 'page'); if (!b.ink.img && pages[pages.length - 1] && pages[pages.length - 1].id === b.id && bb.y + bb.h > 0.8 * (b.ink.h || 1100)) addPage(b.id, true); };
    if (c && typeof INK_CUR !== 'undefined') requestAnimationFrame(() => { if (c.box.isConnected) INK_CUR.apply(c.box); });
  } else { const c = Ink.ctl[b.id]; if (c && c.box === slot.querySelector('.drawbox')) c.repaint(); else Ink.paint(slot.querySelector('.drawbox'), Ink.data(b)); const pn = slot.querySelector('.pgn'); if (pn) pn.textContent = i + 1; slot.querySelectorAll('.pgb').forEach(x => x.setAttribute('aria-label', (x.dataset.pg === 'del' ? 'Delete page ' : 'Add a page after page ') + (i + 1))); }
}
function inkDocBar() {
  const bar = $('inkdocbar'); const m = state.docs.get(state.docId) || {};
  bar.hidden = !isInkDoc(); document.body.classList.toggle('inkdoc', isInkDoc());
  if (typeof PZ !== 'undefined') PZ.sync();
  if (!isInkDoc()) { placeInkBar(); return; }
  const z = Math.round((typeof PZ !== 'undefined' ? PZ.z : 1) * 100);
  const typed = m.typed && state.docs.get(m.typed) && !state.docs.get(m.typed).trashed;
  // one slim row: drawing tools + full page + "⋯" (everything you set once per page lives in the menu)
  const pb = (k, ic, t, x) => '<button class="btn ib' + (x && x.on ? ' on' : '') + '" data-pa="' + k + '" title="' + t + '" aria-label="' + t.replace(/ \(.*$/, '') + '"' + (x && x.a || '') + '>' + ic + '</button>', I = Panel.IC;
  bar.innerHTML = '<div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="page"><span class="fsonly">' + pb('undo', I.undo, 'Undo (⌘Z)') + pb('redo', I.redo, 'Redo (⇧⌘Z)') + '<span class="vsep"></span></span>' + Ink.toolsHtml() + '<span class="vsep"></span>' + Ink.toolBtn('cbox', 'Comment on an area: drag a box around it') +
    pb('full', I.big, PZ.full ? 'Leave full screen (Esc)' : 'Full screen (Esc to leave)', { on: PZ.full }) +
    '<span class="imwrap"><button class="btn ib" data-pa="more" title="Paper, pages, zoom and more" aria-label="Paper, pages, zoom and more" aria-haspopup="true">⋯</button><div class="inkmore" hidden>' +
      '<div class="imrow"><span class="iml">Zoom</span><span class="zgrp"><button class="btn ib" data-pa="zo" title="Zoom out (⌘−, pinch, or ⌘/Ctrl + scroll)">−</button><button class="btn zl" data-pa="zfit" title="Reset zoom (⌘0)">' + z + '%</button><button class="btn ib" data-pa="zi" title="Zoom in (⌘+, pinch, or ⌘/Ctrl + scroll)">+</button></span></div>' +
      '<div class="imrow"><span class="iml">Paper</span><select data-pa="bg" aria-label="Paper">' + [['lines', 'lined'], ['grid', 'grid'], ['plain', 'blank']].map(x => '<option value="' + x[0] + '"' + ((m.bg || 'lines') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></div>' +
      '<label class="imrow hint" title="A finger or palm never draws: one finger scrolls, two fingers zoom. Only the stylus (or mouse) writes."><input type="checkbox" data-ia="penonly"' + (Ink.penOnly ? ' checked' : '') + '> Stylus only (finger scrolls)</label>' +
      '<label class="imrow hint" title="Hold the pen still at the end of a stroke to turn it into a straight line, box or circle"><input type="checkbox" data-ia="snap"' + (Ink.snapPages ? ' checked' : '') + '> Hold pen still to snap shapes</label>' +
      '<button class="imi fsonly" data-pa="cmts">' + (document.body.classList.contains('nocmts') ? 'Show comments' : 'Hide comments') + '</button><button class="imi" data-pa="add">Add a page</button><button class="imi" data-pa="delpg" title="Delete this page or a range of pages (you can undo)">Delete pages…</button><button class="imi" data-pa="pdf" title="Insert a PDF as pages you can write on">Write on a PDF…</button><button class="imi" data-pa="export" title="Save the pages as a PDF (choose the page size) — e.g. to hand in homework">Save as PDF…</button>' +
      (typed ? '<button class="imi" data-pa="typed">Open the typed version</button>' : '') + '<button class="imi go" data-pa="convert" title="Claude types up every page into a new, linked typed note. Your handwriting stays as it is.">Convert to typed notes</button>' +
    '</div></span></div>';
  placeInkBar();
}
// wide windows: the drawing tools sit in the top bar itself (one toolbar row in total); otherwise a slim row above the page
function placeInkBar() {
  const bar = $('inkdocbar'), hdr = document.querySelector('header.bar'), home = $('inkhome'); if (!bar || !hdr || !home) return;
  const toHome = () => { if (bar.parentElement !== home.parentElement || bar.previousElementSibling !== home) home.after(bar); bar.classList.remove('inhdr'); };
  if (!isInkDoc()) { toHome(); return; }
  if (typeof PZ !== 'undefined' && PZ.full) { toHome(); PZ.layout(); return; } // full screen hides the top bar: the tools sit above the page
  if (bar.parentElement !== hdr) $('barTitle').after(bar); bar.classList.add('inhdr');
  if (hdr.scrollWidth > hdr.clientWidth + 1 || hdr.offsetHeight > 54) toHome();
  if (typeof PZ !== 'undefined') PZ.layout();
}
let pibT; window.addEventListener('resize', () => { clearTimeout(pibT); pibT = setTimeout(placeInkBar, 120); });
document.addEventListener('pointerdown', e => { const mm = document.querySelector('#inkdocbar .inkmore'); if (mm && !mm.hidden && !e.target.closest('.imwrap')) mm.hidden = true; }, true);
$('inkdocbar').addEventListener('mousedown', e => { if (!e.target.closest('select,input')) e.preventDefault(); });
$('sideBody').addEventListener('scroll', () => { const sb = $('sideBody'); sb.classList.toggle('scrolled', sb.scrollTop > 2); }, { passive: true });
$('inkdocbar').addEventListener('click', e => {
  const pa = e.target.closest('[data-pa]');
  if (pa && pa.dataset.pa === 'more') { const mm = $('inkdocbar').querySelector('.inkmore'); mm.hidden = !mm.hidden; if (!mm.hidden) { const r = pa.getBoundingClientRect(); const mw = Math.min(mm.offsetWidth || 264, window.innerWidth - 16); mm.style.right = 'auto'; mm.style.maxWidth = (window.innerWidth - 16) + 'px'; mm.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + 'px'; mm.style.top = (r.bottom + 6) + 'px'; mm.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 14) + 'px'; mm.style.overflowY = 'auto'; } return; }
  if (pa && pa.dataset.pa !== 'zi' && pa.dataset.pa !== 'zo' && pa.dataset.pa !== 'zfit') { const mm = $('inkdocbar').querySelector('.inkmore'); if (mm && pa.closest('.inkmore')) mm.hidden = true; }
  if (pa && pa.dataset.pa === 'add') { addPage(); return; }
  if (pa && pa.dataset.pa === 'delpg') { deletePagesDialog(); return; }
  if (pa && pa.dataset.pa === 'pdf') { pickPrintout(); return; }
  if (pa && pa.dataset.pa === 'zi') { PZ.zoomAt(PZ.z * 1.2); return; }
  if (pa && pa.dataset.pa === 'zo') { PZ.zoomAt(PZ.z / 1.2); return; }
  if (pa && pa.dataset.pa === 'zfit') { PZ.zoomAt(1); return; }
  if (pa && pa.dataset.pa === 'full') { PZ.setFull(!PZ.full); return; }
  if (pa && pa.dataset.pa === 'cmts') { const hide = !document.body.classList.contains('nocmts'); if (hide && Ink.tool === 'cbox') Ink.setTool(Ink.lastInk || 'pen'); setCmtsHidden(hide); inkDocBar(); return; }
  if (pa && pa.dataset.pa === 'undo') { undo(); return; }
  if (pa && pa.dataset.pa === 'redo') { redo(); return; }
  if (pa && pa.dataset.pa === 'export') { exportInkPdf(); return; }
  if (pa && pa.dataset.pa === 'convert') { convertInkDoc(); return; }
  if (pa && pa.dataset.pa === 'typed') { const m = state.docs.get(state.docId); if (m && m.typed) openDoc(m.typed); return; }
  if (pa) return;
  Ink.onBar(e, $('inkdocbar'), () => { const a = Ink.active; if (a && a.mode === 'page' && document.body.contains(a.box)) return a; const first = ordered().find(x => x.type === 'page'); return first ? Ink.ctl[first.id] : null; });
});
$('inkdocbar').addEventListener('change', e => {
  if (e.target.dataset.pa === 'bg') { const m = state.docs.get(state.docId); if (!m) return; m.bg = e.target.value; Store.saveDoc(m); const ids = ordered().filter(x => x.type === 'page').map(x => x.id); change('paper', ids, () => { for (const id of ids) { const b = state.blocks.get(id); b.ink.bg = m.bg; Store.saveBlock(state.docId, b, 0); } }); renderAll(); }
});
// their area comments on a handwritten page (questions, answers) — context for reading it; a box that runs on from another page counts too
function inkPageNotes(pg) {
  const W = (pg.ink && pg.ink.w) || 1000, H = (pg.ink && pg.ink.h) || 1100, f = v => (Math.round(Math.max(0, Math.min(1, v)) * 100) / 100).toString(); const rows = [];
  const add = (c, g) => { if (!c || !g) return; /* resolved threads too: their question and the answer still explain the page */ const th = [c.text ? (c.who === 'claude' ? 'Claude' : 'Student') + ': ' + c.text : ''].concat((c.replies || []).filter(r => r && r.text && !r.pending).map(r => (r.who === 'claude' ? 'Claude' : 'Student') + ': ' + r.text)).filter(Boolean); if (th.length) rows.push('- area x ' + f(g.x / W) + '–' + f((g.x + g.w) / W) + ', y ' + f(g.y / H) + '–' + f((g.y + g.h) / H) + ': ' + th.join(' / ').replace(/\s+/g, ' ').slice(0, 900)); };
  for (const c of pg.comments || []) add(c, c.region);
  for (const p of ordered()) if (p !== pg && p.type === 'page') for (const c of p.comments || []) for (const m of c.more || []) if (m && m.b === pg.id) add(c, m.region);
  return rows.length ? '\nComment threads the student attached to areas of this page (fractions of the page; their questions and the answers). Use them to read the page correctly and to know what the student was unsure about; don\'t copy the threads into the notes:\n' + rows.join('\n').slice(0, 3500) : '';
}
async function convertInkDoc() {
  const src = state.docs.get(state.docId); if (!src || !isInkDoc()) return;
  const pages = ordered().filter(b => b.type === 'page' && Ink.has(b.ink));
  if (!pages.length) { toast('Write something first'); return; }
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const old = src.typed ? state.docs.get(src.typed) : null; const hasOld = !!(old && !old.trashed);
  // first: how Claude should do it (model, and whether to fix mistakes or type it word for word)
  const opt = await new Promise(res => {
    const d = modal('<div class="pdfx cvask"><b>Convert to typed notes</b><p class="hint" style="margin:4px 0 12px">Claude types up ' + (pages.length === 1 ? 'the page' : 'all ' + pages.length + ' pages') + ' into a typed note, linked both ways. Your handwriting stays exactly as it is.</p>' +
      '<div style="font-size:13.5px"><b>How</b>' + INK_MODES.map(([v, l, h]) => '<label style="display:flex;gap:8px;align-items:flex-start;margin-top:6px"><input type="radio" name="cvmode" value="' + v + '"' + (inkMode() === v ? ' checked' : '') + ' style="margin-top:3px"><span><b>' + l + '</b><br><span class="hint">' + h + '</span></span></label>').join('') + '</div>' +
      (hasOld ? '<div style="margin:12px 0 0;font-size:13.5px"><b>You already have a typed version</b> (“' + esc(old.title || '') + '”)<label style="display:flex;gap:8px;margin-top:4px"><input type="radio" name="cvre" value="replace" checked> Replace it — the old one is kept in its version history</label><label style="display:flex;gap:8px;margin-top:2px"><input type="radio" name="cvre" value="copy"> Make a separate copy</label></div>' : '') +
      '<div style="margin:12px 0 4px">' + aiModelPicker() + '</div>' +
      '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:14px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-cv="go">Convert</button></div></div>');
    let done = false; const fin = v => { if (done) return; done = true; clearInterval(w); res(v); };
    const w = setInterval(() => { if (!d.isConnected) fin(null); }, 250);
    d.querySelector('[data-cv="go"]').addEventListener('click', () => { const mm = d.querySelector('input[name="cvmode"]:checked'); const fix = mm ? mm.value : inkMode(); setInkMode(fix); const pref = aiModelRead(d); const re = d.querySelector('input[name="cvre"]:checked'); d.remove(); fin({ fix, pref, replace: hasOld && (!re || re.value === 'replace') }); });
    setTimeout(() => { const g = d.querySelector('[data-cv="go"]'); if (g) g.focus(); }, 0);
  });
  if (!opt) return;
  const allPages = ordered().filter(b => b.type === 'page');
  const res = pages.map(() => null); // per page: { blocks } or { err }
  const pn = i => allPages.indexOf(pages[i]) + 1;
  const m = modal('<div style="width:min(460px,calc(100vw - 48px))"><b>Converting to typed notes</b><p class="hint cvst">Reading page ' + pn(0) + '…</p><div class="cvbar"><i style="width:4%"></i></div><p class="hint cvsub">Your handwritten pages stay exactly as they are. The typed version is a separate note, linked both ways.</p><div class="cvbtns" style="display:flex;gap:6px;justify-content:flex-end"><button class="btn" data-cv="stop">Stop — keep pages done</button></div></div>');
  m.addEventListener('click', e => { if (e.target === m && m.dataset.busy) e.stopImmediatePropagation(); }, true); // a stray click beside the box doesn't hide a running conversion
  const st = t => { m.querySelector('.cvst').textContent = t; };
  let cancelled = false, nm = null;
  const textOf = list => list.map(x => x.type === 'math' ? '$$' + (x.text || '') + '$$' : x.type === 'table' ? (x.rows || []).map(r => r.join(' | ')).join('\n') : (x.title ? x.title + ': ' : '') + (x.text || '')).filter(Boolean).join('\n');
  const run = async (idx) => {
    cancelled = false; m.dataset.busy = '1'; m.querySelector('.cvbar').hidden = false; m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-cv="stop">Stop — keep pages done</button>';
    m.querySelector('[data-cv="stop"]').onclick = () => { cancelled = true; st('Stopping after this page…'); };
    let n = 0;
    for (const i of idx) {
      if (cancelled) break;
      st('Reading page ' + pn(i) + (idx.length > 1 ? ' (' + (n + 1) + ' of ' + idx.length + ')' : '') + '…'); m.querySelector('.cvbar i').style.width = (4 + 92 * n / idx.length) + '%'; n++;
      try {
        const blob = await Ink.png(pages[i].ink, 1.4, { keepBg: false });
        const pk = pages[i].ink;
        const printed = pk.img && pk.text ? '\nThis page is a printed PDF page' + (pk.src ? ' (' + pk.src + ')' : '') + ' the student wrote on. Its printed text, to help you read it accurately (type up the printed content only where the student\'s writing depends on it, e.g. a problem statement they answer):\n<<<\n' + String(pk.text).slice(0, 2500) + '\n>>>' : '';
        let pj = i - 1; while (pj >= 0 && !(res[pj] && res[pj].blocks)) pj--; const prevText = pj >= 0 ? textOf(res[pj].blocks) : '';
        const prev = prevText ? '\nFor continuity, the previous page was typed up as (don\'t repeat it; continue its numbering, notation and any unfinished sentence or derivation):\n<<<\n' + prevText.slice(-2500) + '\n>>>' : '';
        const r = await sample('Turn page ' + pn(i) + ' of ' + allPages.length + ' of a student\'s handwritten lecture notes into ' + (opt.fix === 'study' ? 'clean, organized study notes' : 'typed notes') + '.\nCourse: ' + (src.course || 'math/statistics') + '. Notes title: "' + (src.title || '') + '".\n' +
          (opt.fix === 'study' ? 'Organize it well; put' : 'Keep their structure; put') + ' math in $...$ (LaTeX); make clear definitions/theorems/propositions/lemmas/claims/proofs/examples/problems/solutions into boxes of that kind and headings into h2 / h3. A label written above an arrow is \\xrightarrow{label}; a multi-line derivation is ONE math block with \\begin{aligned} … \\end{aligned}, one step per line aligned at = (&=). For each drawing, graph or diagram include {"type":"diagram","bbox":[x0,y0,x1,y1],"caption":"…"} with its region as fractions of the page (0–1), in reading order.\n' +
          inkTranscribeRules(opt.fix) + printed + inkPageNotes(pages[i]) + prev + '\n\n' + INK_KINDS + '\n' + BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}', aiModelOpts(opt.pref, { images: [blob] }));
        const j = parseJSONReply(r.text); const out = normBlocks(j.blocks);
        if (!out.length) throw { message: 'empty', parse: 1 };
        for (const x of out) { if (x.type === 'ink') x.ink = x.bbox ? cropInk(pages[i].ink, x.bbox) : null; }
        res[i] = { blocks: out.filter(x => x.type !== 'ink' || (x.ink && Ink.has(x.ink))), partial: !!(j._partial || r.truncated) };
      } catch (e) {
        res[i] = { err: e };
        if (e && SAMPLE_STOP.has(e.code)) { for (const k of idx) if (!res[k]) res[k] = { err: e, skipped: 1 }; break; } // asking again now won't help: stop, keep what's done
      }
    }
    delete m.dataset.busy; m.querySelector('.cvbar i').style.width = '100%';
  };
  const failedIdx = () => res.map((x, i) => (!x || x.err) ? i : -1).filter(i => i >= 0);
  // the typed note from the per-page results (a page that didn't work is a box saying so, until it is retried)
  const build = async () => {
    const all = [];
    res.forEach((x, i) => {
      if (x && x.blocks) { all.push(...x.blocks); if (x.partial) all.push({ type: 'box', kind: 'warn', title: 'Page ' + pn(i), text: 'Claude’s answer for this page was cut short — the end of the page may be missing; see the handwritten original.' }); }
      else all.push({ type: 'box', kind: 'warn', title: 'Page ' + pn(i), text: (x ? 'Claude couldn’t read this page (' + cvErr(x.err) + ')' : 'This page wasn’t converted (stopped)') + ' — see the handwritten original, or use Convert again.' });
    });
    if (!nm) {
      if (opt.replace) { nm = old; try { await Store.saveVersion(old.id, 'Before re-converting the handwriting', await Store.blocksOf(old.id)); } catch (e) {} }
      else { nm = { id: uid('d'), title: (src.title || 'Handwritten notes') + ' (typed)' + (hasOld ? ' — copy' : ''), course: src.course || '', created: now(), updated: now(), from: src.id }; if (src.section) nm.section = src.section; state.docs.set(nm.id, nm); }
      nm.from = src.id; nm.updated = now(); Store.saveDoc(nm); src.typed = nm.id; Store.saveDoc(src);
    }
    const prior = await Store.blocksOf(nm.id).catch(() => []);
    if (Store.mode === 'db') for (const b of prior) Store.deleteBlock(nm.id, b.id);
    let pos = 1024; const saved = [];
    for (const x of all) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); delete nb.bbox; if (nb.type === 'ink') nb.ink = Object.assign(nb.ink, x.cap ? { cap: x.cap } : {}); delete nb.cap; nb.pos = pos; pos += 1024; Store.saveBlock(nm.id, nb, 0); saved.push(nb); }
    if (Store.mode !== 'db' && Store.local.docs[nm.id]) { Store.local.docs[nm.id].blocks = Object.fromEntries(saved.map(b => [b.id, clone(b)])); Store.persist(); }
    renderSide(); if (state.docId === src.id) { inkDocBar(); const dl = $('dlink'); if (dl) dl.innerHTML = docLinkHtml(); }
    return all;
  };
  const finish = async () => {
    const ok = res.filter(x => x && x.blocks).length, bad = failedIdx();
    if (!ok) { // nothing worked: no empty note, and the handwriting keeps pointing at the old typed version
      const e = (res.find(x => x && x.err) || {}).err;
      st(cancelled ? 'Stopped before any page was done — nothing was created.' : 'Claude couldn’t read any page' + (e ? ' (' + cvErr(e) + ')' : '') + ' — nothing was created.'); m.querySelector('.cvsub').textContent = e && e.code === 'rate_limited' ? 'Wait a minute, then try again.' : '';
      m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-x="cancel">Close</button>' + (cancelled || (e && SAMPLE_STOP.has(e.code) && e.code !== 'rate_limited' && e.code !== 'session_expired') ? '' : '<button class="btn go" data-cv="retry">Try again</button>');
      const rb = m.querySelector('[data-cv="retry"]'); if (rb) rb.onclick = async () => { await run(bad); finish(); };
      return;
    }
    const all = await build();
    const nfix = opt.fix !== 'exact' ? inkFixCount(all) : 0;
    const msg = (bad.length ? 'Typed version made — ' + ok + ' of ' + pages.length + ' pages' : 'Typed version ' + (opt.replace ? 'replaced' : 'created')) + (nfix ? ' · ' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ' marked ✎' : '');
    if (!bad.length) { m.remove(); toast(msg, 'Open it', () => openDoc(nm.id)); return; }
    const why = [...new Set(bad.map(i => res[i] ? cvErr(res[i].err) : 'stopped'))].join('; ');
    st(msg + '.'); m.querySelector('.cvbar').hidden = true; m.querySelector('.cvsub').textContent = 'Not converted: page' + (bad.length > 1 ? 's ' : ' ') + bad.map(pn).join(', ') + ' (' + why + '). Each has a box in the typed note.';
    m.querySelector('.cvbtns').innerHTML = '<button class="btn" data-x="cancel">Close</button><button class="btn" data-cv="open">Open it</button><button class="btn go" data-cv="retry">Retry ' + (bad.length > 1 ? bad.length + ' pages' : 'page ' + pn(bad[0])) + '</button>';
    m.querySelector('[data-cv="open"]').onclick = () => { m.remove(); openDoc(nm.id); };
    m.querySelector('[data-cv="retry"]').onclick = async () => { await run(bad); finish(); };
  };
  await run(pages.map((_, i) => i));
  finish();
}
function docLinkHtml() {
  const m = state.docs.get(state.docId) || {}; const o = m.typed ? state.docs.get(m.typed) : m.from ? state.docs.get(m.from) : null;
  if (!o || o.trashed) return '';
  return '<button class="lnk doclink" data-golink="' + esc(o.id) + '">↔ ' + (m.typed ? 'Typed version' : 'Handwritten original') + '</button>';
}
document.addEventListener('click', e => { const g = e.target.closest && e.target.closest('[data-golink]'); if (g) openDoc(g.dataset.golink); });
// readable text of a selection in rendered notes: formulas come back as $LaTeX$ instead of KaTeX's duplicate text
function selSource(range) {
  // a selection that starts or ends inside a formula takes the whole formula, so the quote keeps its $tex$ and can be found again
  const kOf = n => { const e = n && (n.nodeType === 1 ? n : n.parentElement); return e && e.closest('.katex'); };
  const k0 = kOf(range.startContainer), k1 = kOf(range.endContainer);
  if (k0 || k1) { range = range.cloneRange(); if (k0) range.setStartBefore(k0); if (k1) range.setEndAfter(k1); }
  const frag = range.cloneContents(); const box = document.createElement('div'); box.appendChild(frag);
  box.querySelectorAll('.katex').forEach(k => { const a = k.querySelector('annotation'); k.replaceWith(document.createTextNode(a ? '$' + a.textContent.trim() + '$' : k.textContent)); });
  box.querySelectorAll('.katex-mathml,button,.drawbox,svg,canvas,script,style').forEach(k => k.remove());
  return box.textContent.replace(/\u200b/g, '').replace(/\s+/g, ' ').trim();
}
// the block a selection is in, and the selection clipped to that block's text (a drag that runs past the end of a block still counts)
function selBlock(sel) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const el = n => n && (n.nodeType === 1 ? n : n.parentElement);
  const r0 = sel.getRangeAt(0);
  let blk = el(r0.startContainer) && el(r0.startContainer).closest('.blk');
  if (!blk || !blk.querySelector('.slot .view')) { const a = el(sel.anchorNode); blk = a && a.closest('.blk'); }
  if (!blk) return null;
  const view = blk.querySelector('.slot .view'); if (!view) return null;
  const body = view.querySelector(':scope > .bx > .bb') || view;
  const br = document.createRange(); br.selectNodeContents(body);
  const r = r0.cloneRange();
  if (r.compareBoundaryPoints(Range.END_TO_START, br) >= 0 || r.compareBoundaryPoints(Range.START_TO_END, br) <= 0) return null; // no overlap with the text
  if (r.compareBoundaryPoints(Range.START_TO_START, br) < 0) r.setStart(br.startContainer, br.startOffset);
  if (r.compareBoundaryPoints(Range.END_TO_END, br) > 0) r.setEnd(br.endContainer, br.endOffset);
  if (r.collapsed) return null;
  return { blk, id: blk.dataset.id, body, range: r };
}
// every block a selection touches (in order), each with the selection clipped to its text and the quoted part
function selBlocks(sel) {
  if (!sel || sel.isCollapsed || !sel.rangeCount) return [];
  const r0 = sel.getRangeAt(0); const out = [];
  for (const blk of document.querySelectorAll('#blocks .blk')) {
    if (!r0.intersectsNode(blk)) continue;
    const view = blk.querySelector('.slot .view'); if (!view) continue;
    const body = view.querySelector(':scope > .bx > .bb') || view;
    const br = document.createRange(); br.selectNodeContents(body);
    if (r0.compareBoundaryPoints(Range.END_TO_START, br) >= 0 || r0.compareBoundaryPoints(Range.START_TO_END, br) <= 0) continue;
    const r = r0.cloneRange();
    if (r.compareBoundaryPoints(Range.START_TO_START, br) < 0) r.setStart(br.startContainer, br.startOffset);
    if (r.compareBoundaryPoints(Range.END_TO_END, br) > 0) r.setEnd(br.endContainer, br.endOffset);
    if (r.collapsed) continue; const q = selSource(r).trim(); if (!q) continue;
    out.push({ blk, id: blk.dataset.id, body, range: r, q });
  }
  return out;
}
// map a selection in the rendered block back to the characters of its source text (so formatting works across math and bold)
function srcSpanOf(b, body, range) { return srcSpanOfText(b.text || '', body, range); }
function srcSpanOfText(src, body, range) {
  src = String(src || ''); const flat = [];
  const walk = a => { for (const n of a) { if (n.t === 'text' || n.t === 'code' || n.t === 'math' || n.t === 'dmath' || n.t === 'ref') flat.push(n); else if (Array.isArray(n.v)) walk(n.v); } };
  for (const bl of C.parseNote(src)) { if (bl.type === 'p') bl.lines.forEach(walk); else bl.items.forEach(walk); }
  const su = [], math = []; let p = 0;
  for (const n of flat) {
    if (n.t === 'ref') { const t = '@[' + n.id + ']', k = src.indexOf(t, p); if (k < 0) return null; su.push([k, k + t.length]); p = k + t.length; continue; }
    if (n.t === 'math' || n.t === 'dmath') {
      const mv = n.src != null ? n.src : n.v; const k = src.indexOf(mv, p); if (k < 0) return null; let s = k, e = k + mv.length, t = s;
      while (t > 0 && src[t - 1] === ' ') t--; if (src[t - 1] === '$') { s = t; while (s > 0 && src[s - 1] === '$') s--; }
      t = e; while (t < src.length && src[t] === ' ') t++; if (src[t] === '$') { e = t; while (e < src.length && src[e] === '$') e++; }
      su.push([s, e]); math.push([s, e]); p = e; continue;
    }
    const v = String(n.v || ''); const k = src.indexOf(v, p);
    if (k >= 0) { for (let i = 0; i < v.length; i++) if (!/\s/.test(v[i])) su.push([k + i, k + i + 1]); p = k + v.length; }
    else for (const c of v) { if (/\s/.test(c)) continue; const j = src.indexOf(c, p); if (j < 0) return null; su.push([j, j + 1]); p = j + 1; }
  }
  const du = [];
  const walkD = n => { for (const ch of n.childNodes) {
    if (ch.nodeType === 3) { const t = ch.nodeValue; for (let i = 0; i < t.length; i++) if (!/\s/.test(t[i]) && t[i] !== '​' && t[i] !== '﻿') du.push({ n: ch, i }); }
    else if (ch.nodeType === 1) { if (ch.classList.contains('katex') || ch.matches('a.ref')) du.push({ n: ch, atom: 1 }); else if (!ch.matches('button,.drawbox,svg,canvas,script,style,.katex-mathml,.secn')) walkD(ch); } } };
  walkD(body);
  if (du.length !== su.length || !du.length) return null;
  const inR = u => u.atom ? range.intersectsNode(u.n) : (range.comparePoint(u.n, u.i) >= 0 && range.comparePoint(u.n, u.i + 1) <= 0);
  let a = -1, z = -1; du.forEach((u, k) => { if (inR(u)) { if (a < 0) a = k; z = k; } });
  if (a < 0) return null;
  let s = su[a][0], e = su[z][1];
  // keep *bold* / _italic_ / `code` / ==highlight== pairs whole, so the new markup nests cleanly
  const masked = src.split(''); for (const [ms, me] of math) for (let i = ms; i < me; i++) masked[i] = ' ';
  const M = masked.join('');
  // ==highlights== the selection touches: take them in whole (a new highlight replaces them; other formats wrap around them)
  const hp = []; { const re = /==(\{[a-z]+\})?/g; let m, open = null; while ((m = re.exec(M))) { if (!open) open = [m.index, m.index + m[0].length, m[1] ? m[1].slice(1, -1) : 'yellow']; else { hp.push([open[0], open[1], m.index, m.index + 2, open[2]]); open = null; } } }
  const touched = () => hp.filter(h => h[0] < e && h[3] > s);
  for (let g = 0; g < 3; g++) for (const mk of ['*', '_', '`']) {
    const cnt = (x, y) => { let c = 0, i = x; while ((i = M.indexOf(mk, i)) >= 0 && i < y) { c++; i += mk.length; } return c; };
    if (cnt(s, e) % 2) { if (cnt(0, s) % 2) { const j = M.lastIndexOf(mk, s - 1); if (j >= 0) s = j; } else { const j = M.indexOf(mk, e); if (j >= 0) e = j + mk.length; } }
  }
  for (const h of touched()) { s = Math.min(s, h[0]); e = Math.max(e, h[3]); }
  return { s, e, hl: touched() };
}
window.__nb = { texParts: (t) => texParts(t), texPieces: (t) => texPieces(t), partialTex: (k, r) => partialTex(k, r), convertBlocks: (ids, t) => convertBlocks(ids, t), get Ink() { return Ink; }, get Store() { return Store; }, setPts: (s, a) => setPts(s, a), sPts: (s) => sPts(s), stats: NBSTATS, get state() { return state; }, get RT() { return RT; }, get Panel() { return Panel; }, get Books() { return Books; }, get renderCmts() { return renderCmts; }, selSource: (r) => selSource(r), selBlock: (x) => selBlock(x), srcSpanOf: (b, body, r) => srcSpanOf(b, body, r), srcSpanOfText: (s, body, r) => srcSpanOfText(s, body, r), linearOf: (x) => linearOf(x), markAnchors: (el, b) => markAnchors(el, b), exportZip: (o) => exportZip(o) };

// ---------------------------------------------------------------- PDF printout (like OneNote): each page becomes a picture you can write on
function pickPrintout(afterId) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'application/pdf,.pdf';
  inp.onchange = () => { const f = inp.files && inp.files[0]; if (f) insertPrintout(f, afterId); };
  inp.click();
}
async function insertPrintout(file, afterId) {
  if (!state.docId) return;
  try { await pdfjsReady(); } catch (e) { toast('The PDF reader didn’t load. Try again in a moment.'); return; }
  if (!Store.assets) { toast('Saving pictures isn’t available here.'); return; }
  if (state.editing) stopEdit();
  let pdf; try { pdf = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; } catch (e) { toast('Couldn’t open that PDF.'); return; }
  const n = pdf.numPages; const MAX = 60;
  if (n > MAX) toast('That PDF has ' + n + ' pages — inserting the first ' + MAX + '.');
  const ink = isInkDoc(); const W = ink ? 850 : 1000; const name = (file.name || 'PDF').replace(/\.pdf$/i, '');
  let after = afterId || (ink ? (ordered().filter(x => x.type === 'page').pop() || {}).id : (state.editing || selIds().pop() || state.order[state.order.length - 1]));
  const made = [];
  for (let i = 1; i <= Math.min(n, MAX); i++) {
    toast('Inserting “' + name + '” — page ' + i + ' of ' + Math.min(n, MAX) + '…');
    try {
      const page = await pdf.getPage(i); const v1 = page.getViewport({ scale: 1 }); const sc = Math.min(2.2, 1500 / v1.width); const vp = page.getViewport({ scale: sc });
      const cv = document.createElement('canvas'); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85)); cv.width = 0;
      let text = ''; try { const tc = await page.getTextContent(); text = tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : '')).join('').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 8000); } catch (e) {}
      const up = await Store.assets.upload(blob, { type: 'image/jpeg' });
      const ph = Math.round(W * v1.height / v1.width); // on screen every page is as wide as the column (the PDF page's shape); Save as PDF uses its real size (pt)
      const data = { ink: { w: W, h: ph, ih: ph, bg: 'plain', img: up.id, src: name + ', p. ' + i, text, pt: [Math.round(v1.width * 100) / 100, Math.round(v1.height * 100) / 100], strokes: [], shapes: [] } };
      const b = newBlock(ink ? 'page' : 'ink', data); b.pos = posAfter(after); if (state.asideMode && !ink) b.aside = { t: now() };
      state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); made.push(b.id); after = b.id;
      if (i === 1) { renderAll(); const el = $('b-' + b.id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    } catch (e) { toast('Stopped at page ' + i + ' (' + ((e && (e.code || e.message)) || 'error') + ').'); break; }
  }
  if (made.length) { record('insert printout', Object.fromEntries(made.map(id => [id, null])), made); renderAll(); toast('Inserted ' + made.length + ' page' + (made.length > 1 ? 's' : '') + ' of “' + name + '” — draw on them with the pen'); }
  try { pdf.destroy(); } catch (e) {}
}

// ---------------------------------------------------------------- handwritten notes: zoom, full page, PDF export
// pages zoom inside their own viewport; the white sheet (title, toolbar) stays put
function inkScroller() { return isInkDoc() ? $('blocks') : $('scroll'); }
// perf: before the visibility watcher has reported, a notebook page far off screen isn't drawn (it is, once it scrolls near)
function inkFarOff(box) { if (!('IntersectionObserver' in window) || !box.closest('.blk-page')) return false; const sc = inkScroller(); if (!sc) return false; const r = box.getBoundingClientRect(), R = sc.getBoundingClientRect(); return r.bottom < R.top - 1600 || r.top > R.bottom + 1600 || r.right < R.left - 1600 || r.left > R.right + 1600; }
var PZ = {
  z: Math.max(0.5, Math.min(3, +(lsGet('nb.pgzoom') || 1) || 1)), full: false, raf: 0, pend: null,
  layout() {
    const bd = document.body; const ink = isInkDoc();
    bd.classList.toggle('inkfull', ink && PZ.full); bd.classList.toggle('pz', ink);
    bd.style.setProperty('--pz', String(PZ.z));
    if (!ink) return;
    const sc = $('scroll'), bl = $('blocks'); const sr = sc.getBoundingClientRect(); const top = bl.getBoundingClientRect().top - sr.top + sc.scrollTop; // where the pages start inside the sheet
    const vh = Math.min(sc.clientHeight, window.innerHeight - Math.max(0, sr.top)); const pp = $('paper'), sh = $('sheet');
    const below = pp && sh ? Math.max(0, Math.min(120, pp.getBoundingClientRect().bottom - bl.getBoundingClientRect().bottom + (parseFloat(getComputedStyle(sh).paddingBottom) || 0))) : 16; // the sheet's own margin under the pages
    bd.style.setProperty('--pvh', Math.max(320, Math.floor(vh - top - below)) + 'px');
  },
  quick() { let w = 0; for (const b of ordered()) if (b.type === 'page') { const c = Ink.ctl[b.id]; if (c && c.box && c.box.isConnected) { if (c.label) c.commitLabel(); if (!w) w = c.box.clientWidth; Ink.quickScale(c, w); } } },
  repaint() { for (const b of ordered()) if (b.type === 'page') { const c = Ink.ctl[b.id]; if (c && document.body.contains(c.box)) { if (c.label) c.commitLabel(); c.repaint(); } } },
  label() { const l = document.querySelector('#inkdocbar [data-pa="zfit"]'); if (l) l.textContent = Math.round(PZ.z * 100) + '%'; const f = document.querySelector('#inkdocbar [data-pa="full"]'); if (f) { f.classList.toggle('on', PZ.full); f.title = PZ.full ? 'Leave full screen (Esc)' : 'Full screen — the pages fill the window (Esc to leave)'; } },
  // zoom keeping the point under (cx, cy) in place
  zoomAt(z, cx, cy) {
    z = Math.max(0.5, Math.min(3, z)); const vp = $('blocks'); const r0 = vp.getBoundingClientRect();
    if (cx == null) { cx = r0.left + vp.clientWidth / 2; cy = r0.top + Math.min(vp.clientHeight, window.innerHeight - r0.top) / 3; }
    PZ.pend = { z, cx, cy }; if (PZ.raf) return;
    PZ.raf = requestAnimationFrame(() => {
      PZ.raf = 0; const p = PZ.pend; if (!p) return; PZ.pend = null;
      const r = vp.getBoundingClientRect(); const ax = vp.scrollLeft + p.cx - r.left, ay = vp.scrollTop + p.cy - r.top; const sw = vp.scrollWidth || 1, sh = vp.scrollHeight || 1;
      PZ.z = p.z; lsSet('nb.pgzoom', String(PZ.z)); PZ.layout(); PZ.quick(); PZ.label();
      vp.scrollLeft = ax * vp.scrollWidth / sw - (p.cx - r.left); vp.scrollTop = ay * vp.scrollHeight / sh - (p.cy - r.top);
    });
  },
  // full screen: the pages fill the window (top bar, notes list and comments hidden; the drawing tools stay). Uses the browser's
  // real full screen when the page is allowed to; inside an embed that forbids it, the same layout simply covers the window.
  setFull(on) { if (on === PZ.full) return; const at = PZ.anchor(); const mm = document.querySelector('#inkdocbar .inkmore'); if (mm) mm.hidden = true; closePops();
    // (full screen keeps the comments column: area comments and their cards work there too)
    PZ.full = on; if (on) PZ.enterFs(); else PZ.exitFs(); placeInkBar(); PZ.layout(); PZ.repaint(); PZ.label(); PZ.restore(at); window.dispatchEvent(new Event('resize')); requestAnimationFrame(() => { PZ.layout(); PZ.restore(at); if (typeof layoutCmts === 'function') layoutCmts(); }); },
  // the page you're on and how far down it you are, so a change of layout (full screen, window size) doesn't lose your place
  anchor() { const bl = $('blocks'); const pages = ordered().filter(x => x.type === 'page'); const p = pages[pageInView()]; const el = p && $('b-' + p.id); if (!bl || !el) return null; const r = bl.getBoundingClientRect(), q = el.getBoundingClientRect(); return { id: p.id, f: (r.top - q.top) / (q.height || 1), x: bl.scrollWidth > bl.clientWidth ? (bl.scrollLeft + bl.clientWidth / 2) / bl.scrollWidth : null }; },
  restore(a) { const bl = $('blocks'), el = a && $('b-' + a.id); if (!bl || !el) return; const r = bl.getBoundingClientRect(), q = el.getBoundingClientRect(); bl.scrollTop += q.top + a.f * q.height - r.top; if (a.x != null) bl.scrollLeft = a.x * bl.scrollWidth - bl.clientWidth / 2; },
  fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || null; },
  enterFs() { const de = document.documentElement; if (PZ.fsEl()) return; try { const r = de.requestFullscreen ? de.requestFullscreen({ navigationUI: 'hide' }) : de.webkitRequestFullscreen ? de.webkitRequestFullscreen() : null; if (r && r.catch) r.catch(() => {}); } catch (e) {} },
  exitFs() { if (!PZ.fsEl()) return; try { const r = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen ? document.webkitExitFullscreen() : null; if (r && r.catch) r.catch(() => {}); } catch (e) {} },
  sync() { if (!isInkDoc() && PZ.full) { PZ.full = false; PZ.exitFs(); } PZ.layout(); PZ.label(); if (typeof TZ !== 'undefined') TZ.apply(); if (isInkDoc()) requestAnimationFrame(() => PZ.layout()); }
};
let pzCmt = 0; $('blocks').addEventListener('scroll', () => { if (!isInkDoc() || pzCmt) return; pzCmt = requestAnimationFrame(() => { pzCmt = 0; if (typeof layoutCmts === 'function') layoutCmts(); }); }, { passive: true });
$('scroll').addEventListener('wheel', e => { if (!isInkDoc() || !(e.ctrlKey || e.metaKey) || e.target.closest('.rpanel,.modal')) return; e.preventDefault(); const d = Math.max(-20, Math.min(20, e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1))); PZ.zoomAt((PZ.pend ? PZ.pend.z : PZ.z) * Math.exp(-d * 0.01), e.clientX, e.clientY); }, { passive: false });
let pzG = 1; $('scroll').addEventListener('gesturestart', e => { if (!isInkDoc()) return; e.preventDefault(); pzG = PZ.z; });
$('scroll').addEventListener('gesturechange', e => { if (!isInkDoc()) return; e.preventDefault(); PZ.zoomAt(pzG * e.scale, e.clientX, e.clientY); });
// two-finger pinch on a tablet
const pzT = new Map(); let pzPinch = null;
document.addEventListener('pointerdown', e => {
  if (e.pointerType === 'pen' && pzT.size) { pzT.clear(); pzPinch = null; }
  if (e.pointerType !== 'touch' || !isInkDoc() || !e.target.closest('#blocks') || Ink.palm(e)) return;
  pzT.set(e.pointerId, [e.clientX, e.clientY]);
  if (pzT.size === 2) { const [a, b] = [...pzT.values()]; pzPinch = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, z0: PZ.z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; for (const c of Object.values(Ink.ctl)) if (c && c.cancel) c.cancel(); e.stopPropagation(); e.preventDefault(); }
}, true);
document.addEventListener('pointermove', e => {
  if (!pzPinch || !pzT.has(e.pointerId)) return; pzT.set(e.pointerId, [e.clientX, e.clientY]); e.stopPropagation();
  const [a, b] = [...pzT.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const sc = inkScroller(); sc.scrollLeft -= m[0] - pzPinch.m[0]; sc.scrollTop -= m[1] - pzPinch.m[1]; pzPinch.m = m;
  PZ.zoomAt(pzPinch.z0 * d / pzPinch.d0, m[0], m[1]);
}, true);
const pzUp = e => { if (!pzT.has(e.pointerId)) return; pzT.delete(e.pointerId); if (pzT.size < 2) pzPinch = null; };
document.addEventListener('pointerup', pzUp, true); document.addEventListener('pointercancel', pzUp, true);
document.addEventListener('keydown', e => {
  if (!isInkDoc() || !(e.metaKey || e.ctrlKey) || e.altKey || e.target.closest('input,textarea,[contenteditable="true"],.dlabel-wrap')) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); PZ.zoomAt(PZ.z * 1.2); } else if (e.key === '-') { e.preventDefault(); PZ.zoomAt(PZ.z / 1.2); } else if (e.key === '0') { e.preventDefault(); PZ.zoomAt(1); }
});
document.addEventListener('keydown', e => { if (e.key !== 'Escape' || !isInkDoc()) return; const mm = document.querySelector('#inkdocbar .inkmore:not([hidden])'); if (!mm && !document.querySelector('.menu,.pop.shpgrid')) return;
  if (mm) mm.hidden = true; closePops(); e.preventDefault(); e.stopPropagation(); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && PZ.full && isInkDoc() && !document.querySelector('.modal') && !(Ink.active && Ink.active.sel && Ink.active.sel.size) && !e.target.closest('input,textarea,.dlabel-wrap')) PZ.setFull(false); });
const pzFsChange = () => { const on = !!PZ.fsEl(); document.body.classList.toggle('fsapi', on); if (on) PZ.fsApi = true; else if (PZ.fsApi) { PZ.fsApi = false; if (PZ.full) PZ.setFull(false); } if (PZ.full) requestAnimationFrame(() => { PZ.layout(); if (typeof layoutCmts === 'function') layoutCmts(); }); };
document.addEventListener('fullscreenchange', pzFsChange); document.addEventListener('webkitfullscreenchange', pzFsChange);
let pzRz; window.addEventListener('resize', () => { if (!isInkDoc()) return; clearTimeout(pzRz); pzRz = setTimeout(() => { PZ.layout(); }, 120); });
if (typeof ResizeObserver !== 'undefined') { let w0 = 0, raf = 0; new ResizeObserver(() => { const bl = $('blocks'); if (!isInkDoc() || Math.abs(bl.clientWidth - w0) < 2) { w0 = bl.clientWidth; return; } w0 = bl.clientWidth;
  cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (!isInkDoc()) return; const at = PZ.anchor(); PZ.layout(); PZ.quick(); PZ.restore(at); if (typeof layoutCmts === 'function') layoutCmts(); }); }).observe($('blocks')); }
// an area comment you can't see (full screen hides the comments): drop it if nothing was written in it
function inkDropEmptyCmt() {
  const cid = state.editingCmt; if (!cid) return; for (const b of state.blocks.values()) { const c = (b.comments || []).find(x => x.id === cid);
    if (!c) continue; const ta = document.querySelector('#cmtList .cmt[data-cid="' + cid + '"] textarea[data-ctext]'); const draft = (ta && ta.value) || (typeof cmtDrafts !== 'undefined' && cmtDrafts['e:' + cid]) || '';
    if (c.region && !(c.text || '').trim() && !(c.replies || []).length && !String(draft).trim()) { b.comments = b.comments.filter(x => x !== c); state.editingCmt = null; if (state.activeCmt === cid) state.activeCmt = null; Store.saveBlock(state.docId, b, 0); if (typeof refreshCmtCards === 'function') refreshCmtCards(b); } return; }
}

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
function exportInkPdf() {
  const m0 = state.docs.get(state.docId) || {}; const pages = ordered().filter(b => b.type === 'page');
  if (!pages.length) { toast('No pages yet'); return; }
  const last = (() => { try { return JSON.parse(lsGet('nb.pdfopts') || '{}'); } catch (e) { return {}; } })();
  if (pages.some(b => b.ink && b.ink.img) && !last.v2) last.size = 'orig'; // PDF printouts in this note: keep their page size unless you chose otherwise since
  const nm = ((m0.title || 'Handwritten notes').replace(/[\\/:*?"<>|]+/g, '').trim() || 'notes');
  const m = modal('<div class="pdfx"><b>Save as PDF</b><p class="hint" style="margin:4px 0 12px">Each note page becomes one PDF page — ready to hand in.</p>' +
    '<label class="pxr"><span>Page size</span><select data-p="size">' + Object.entries(PDF_SIZES).map(([k, v]) => '<option value="' + k + '"' + ((last.size || 'letter') === k ? ' selected' : '') + '>' + v[0] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Margins</span><select data-p="mar">' + [['0', 'None'], ['18', 'Small (¼ in)'], ['36', 'Normal (½ in)'], ['54', 'Wide (¾ in)']].map(x => '<option value="' + x[0] + '"' + (String(last.mar != null ? last.mar : 18) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Orientation</span><select data-p="ori">' + [['auto', 'Automatic'], ['portrait', 'Portrait'], ['landscape', 'Landscape']].map(x => '<option value="' + x[0] + '"' + ((last.ori || 'auto') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Pages</span><input data-p="range" placeholder="All (or e.g. 1-3, 5)"><small class="hint">of ' + pages.length + '</small></label>' +
    '<label class="pxr"><span>File name</span><input data-p="name" value="' + esc(nm) + '"><small class="hint">.pdf</small></label>' +
    '<label class="pxr"><span>Quality</span><select data-p="mode"><option value="vector"' + (last.mode !== 'image' ? ' selected' : '') + '>Sharp vector — crisp at any zoom, small, selectable text</option><option value="image"' + (last.mode === 'image' ? ' selected' : '') + '>Image — each page as a picture</option></select></label>' +
    '<label class="hint pxc"><input type="checkbox" data-p="bg"' + (last.bg ? ' checked' : '') + '> include the ruled lines / grid</label>' +
    '<label class="hint pxc"><input type="checkbox" data-p="skip"' + (last.skip !== false ? ' checked' : '') + '> skip empty pages</label>' +
    '<div class="pxst hint"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-p="go">Save PDF</button></div></div>');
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
// one handwritten stroke → PDF curves (same midpoint curve the screen uses; width changes start a new run)
function strokePdf(s) {
  const p = sPts(s); const n = p.length / 3; if (!n) return '';
  const X = i => p[i * 3], Y = i => p[i * 3 + 1], MX = i => (p[i * 3] + p[i * 3 + 3]) / 2, MY = i => (p[i * 3 + 1] + p[i * 3 + 4]) / 2;
  if (n === 1) { const r = Math.max(0.6, s.w * (0.5 + p[2] / 100)) / 2, k = 0.5523 * r, x = X(0), y = Y(0); return pdfRgb(s.c) + ' rg ' + [x + r, y, 'm', x + r, y + k, x + k, y + r, x, y + r, 'c', x - k, y + r, x - r, y + k, x - r, y, 'c', x - r, y - k, x - k, y - r, x, y - r, 'c', x + k, y - r, x + r, y - k, x + r, y, 'c'].map(v => typeof v === 'number' ? PF(v) : v).join(' ') + ' f\n'; }
  if (s.t === 'hl') { let o = pdfRgb(s.c) + ' RG ' + PF(s.w) + ' w ' + PF(X(0)) + ' ' + PF(Y(0)) + ' m '; if (n === 2) o += PF(X(1)) + ' ' + PF(Y(1)) + ' l '; else { o += PF(MX(0)) + ' ' + PF(MY(0)) + ' l '; for (let i = 1; i < n - 1; i++) { const q = [X(i), Y(i)], a = [MX(i - 1), MY(i - 1)], b = [MX(i), MY(i)]; o += [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1]), b[0] + 2 / 3 * (q[0] - b[0]), b[1] + 2 / 3 * (q[1] - b[1]), b[0], b[1]].map(PF).join(' ') + ' c '; } o += PF(X(n - 1)) + ' ' + PF(Y(n - 1)) + ' l '; } return o + 'S\n'; }
  const W = i => Math.round(Math.max(0.6, s.w * (0.45 + (p[i * 3 + 2] / 100) * 1.1)) * 8) / 8;
  let o = pdfRgb(s.c) + ' RG '; let curW = -1, open = false;
  const seg = (w, ax, ay, body) => { if (w !== curW || !open) { if (open) o += 'S '; o += PF(w) + ' w ' + PF(ax) + ' ' + PF(ay) + ' m '; curW = w; open = true; } o += body; };
  seg(W(0), X(0), Y(0), PF(MX(0)) + ' ' + PF(MY(0)) + ' l ');
  for (let i = 1; i < n - 1; i++) { const a = [MX(i - 1), MY(i - 1)], q = [X(i), Y(i)], b = [MX(i), MY(i)]; seg(W(i), a[0], a[1], [a[0] + 2 / 3 * (q[0] - a[0]), a[1] + 2 / 3 * (q[1] - a[1]), b[0] + 2 / 3 * (q[0] - b[0]), b[1] + 2 / 3 * (q[1] - b[1]), b[0], b[1]].map(PF).join(' ') + ' c '); }
  seg(W(n - 1), MX(n - 2), MY(n - 2), PF(X(n - 1)) + ' ' + PF(Y(n - 1)) + ' l ');
  return o + 'S\n';
}
// label text: plain words → real PDF text; anything with math / formatting / unusual characters → a sharp image (+ hidden searchable text)
let PDF_KCSS = null;
async function pdfKatexCss() {
  if (PDF_KCSS) return PDF_KCSS;
  const at = new URL('css/katex.css', document.baseURI), css = await (await fetch(at)).text(); // (the pictures are drawn on their own: they need the math fonts and rules inside them)
  const m = css.match(/@font-face\{[^}]*\}/g) || []; let fontCss = '';
  await Promise.all(m.map(async ff => { const u = (ff.match(/url\(([^)]+)\)/) || [])[1]; if (!u) return; try { const b = await (await fetch(new URL(u.replace(/["']/g, ''), at))).blob(); const d = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); fontCss += ff.replace(/url\([^)]+\)/, 'url(' + d + ')'); } catch (e) {} }));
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

// ---------------------------------------------------------------- Google Drive backup & restore (through the viewer's Google Drive connector)
const DRIVE = 'Google Drive';
const DRIVE_FOLDER = 'Lecture Notebook backups';
const Drive = {
  mcp: null, fileArgs: false, cfg: null, dirty: new Set(), timer: null, firstDirty: 0, busy: false, status: 'off', msg: '', lastAt: null,
  twoWay() { return !!window.__web; }, // claude.ai notebook: backup only (user, Nov 14); the website also brings other browsers' changes in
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
    this.cfg = Object.assign({ auto: false, folderId: null, imgFolderId: null, folderUrl: null, files: {}, images: {}, lastAt: null }, c || {});
  },
  saveCfg() {
    const c = JSON.parse(JSON.stringify(this.cfg));
    try { if (Store.mode === 'db') Store.write('settings/drive', () => Store.db.doc('settings/drive').set(c)); else lsSet('nb.drive', JSON.stringify(c)); } catch (e) {}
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
  csig(m, blocks, st) { return hash(JSON.stringify({ r: (st && st.recall) || undefined, t: (m && m.title) || '', c: (m && m.course) || '', b: (blocks || []).filter(b => b && !(b.type === 'p' && !String(b.text || '').trim() && !(b.comments || []).length)).map(b => { const x = clone(b); delete x.updated; delete x.rv; return x; }) })); },
  async localBlocks(id) { return id === state.docId ? ordered().map(clone) : (await Store.blocksOf(id)).map(clone); },
  // the study data a backup carries: the Recall sheet, and what it grew from (not the visuals' versions, which can be megabytes)
  async localStudy(id) { const o = {}; for (const k of ['recall', 'spine', 'explain']) { const v = await StudyDB.get(id, k); if (v) o[k] = v; } return Object.keys(o).length ? o : null; },
  newestFor(files, id) { const tag = '[' + id.slice(-6) + '].notebook.json'; return files.filter(f => String(f.title || '').endsWith(tag)).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''))[0] || null; },
  // a linked note whose Drive copy was replaced by another browser: bring that version here
  async pullOne(id, f) {
    const x = this.cfg.files[id], m = state.docs.get(id); if (!x || !m) return null;
    const local = await this.localBlocks(id), st = await this.localStudy(id);
    const changedHere = x.csig ? this.csig(m, local, st) !== x.csig : (m.updated && x.at && new Date(m.updated).getTime() > new Date(x.at).getTime() + 5000);
    const j = await this.fetchBackup(f.id);
    if (j.meta && j.meta.id !== id) return null;
    if (!changedHere) { await this.importBackup(j, 'replace', f.id); return 'updated'; }
    if (this.csig(j.meta, j.blocks, j.study) === this.csig(m, local, st)) { this.cfg.files[id] = Object.assign({}, x, { fileId: f.id, csig: this.csig(m, local, st), at: now() }); this.saveCfg(); return 'same'; }
    if (this.csig(j.meta, j.blocks) === this.csig(m, local)) { // only the Recall sheets differ: join them card by card, no second copy of the note
      await this.importStudy(id, j.study); this.cfg.files[id] = Object.assign({}, x, { fileId: f.id, csig: this.csig(j.meta, j.blocks, j.study), at: now() }); this.saveCfg(); return 'joined'; }
    // changed in both places: this note stays (and stays linked); the other version comes in as its own note
    await this.importBackup(j, 'copy', null, ' (other browser’s version)');
    this.cfg.files[id] = Object.assign({}, this.cfg.files[id], { fileId: f.id }); this.saveCfg();
    return 'both';
  },
  async pullLinked(manual) {
    if (!this.mcp || this.pulling) return; this.pulling = true; this._pulledAt = Date.now();
    let up = 0, both = 0;
    try {
      const files = this._list || await this.folderFiles();
      for (const id of Object.keys(this.cfg.files)) {
        const d = state.docs.get(id); if (!d || d.trashed) continue;
        const f = this.newestFor(files, id); if (!f || f.id === this.cfg.files[id].fileId) continue;
        const r = await this.pullOne(id, f); if (r === 'updated' || r === 'joined') up++; else if (r === 'both') both++;
      }
      if (up || both) toast((up ? up + ' note' + (up > 1 ? 's' : '') + ' updated from Google Drive' : '') + (up && both ? ' · ' : '') + (both ? both + ' note' + (both > 1 ? 's were' : ' was') + ' changed here and elsewhere — the other version is added as a separate note' : ''));
    } catch (e) { if (manual) toast(this.errText(e)); }
    finally { this.pulling = false; }
    return { up, both };
  },
  // one backup at a time, so an automatic and a manual backup never both upload the same note
  q: Promise.resolve(),
  backupDoc(docId, manual, _a, quiet) { const run = () => this._backupDoc(docId, manual, 0, quiet); const p = this.q.then(run, run); this.q = p.catch(() => {}); return p; },
  async _backupDoc(docId, manual, attempt, quiet) {
    const m = state.docs.get(docId); if (!m || !this.mcp) return null;
    this.busy = true; this.status = 'busy'; this.render();
    try {
      const blocks = docId === state.docId ? ordered().map(clone) : (await Store.blocksOf(docId)).map(clone);
      const body = { format: 'lecture-notebook', v: 1, meta: clone(m), blocks }; const st = await this.localStudy(docId); if (st) body.study = st;
      const sig = hash(JSON.stringify(body));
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
        const ids = [b.img && b.img.asset, b.img && b.img.orig, b.ink && b.ink.img].filter(Boolean); if (!ids.length) continue;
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
      this.cfg.files[docId] = { fileId: fid, sig, csig, at: now() }; this.cfg.lastAt = now(); this.lastAt = this.cfg.lastAt; this.saveCfg();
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
      let files; try { files = await this.folderFiles(); } catch (e) { this.status = 'error'; this.msg = this.errText(e); this.render(); if (manual) toast(this.msg); return; }
      this._list = files;
      if (this.twoWay()) { try { await this.pullLinked(false); } catch (e) {} } // changes made elsewhere come in before anything goes up
      const docs = [...state.docs.values()].filter(d => !d.trashed && !d.example && !d.folder);
      const todo = []; this.foreign = [];
      for (const d of docs) {
        const title = this.baseOf(d) + ' [' + d.id.slice(-6) + '].notebook.json', old = this.baseOf(d) + '.notebook.json';
        const mine = files.filter(f => f.title === title || f.title === old).sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));
        const newest = mine[0];
        // a backup this browser never made or loaded: another browser's copy of this note — never replace it from here
        if (newest && !this.cfg.files[d.id] && this.twoWay()) { this.foreign.push(d.id); continue; }
        const stale = !newest || newest.title !== title || (d.updated && new Date(d.updated).getTime() > new Date(newest.modifiedTime || 0).getTime() + 2000);
        if (stale) todo.push(d);
        else if (mine.length > 1) { for (const f of mine.slice(1)) { try { await this.call('trash_file', { fileId: f.id }); } catch (e) {} } }
      }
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
    if (on) { toast('Backing up all notes to Google Drive…'); await this.backupAll(true); }
  },
  render() {
    const b = $('driveBtn'); if (!b) return;
    if (!this.mcp || (this.mcp.hidden && this.mcp.hidden())) { b.hidden = true; return; }
    const st = this.status; b.hidden = st !== 'error' && st !== 'busy'; // quiet while all is well; ⋯ › Google Drive opens the same menu const ago = this.lastAt ? fmtAgo(this.lastAt) : '';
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
    const m = modal('<div style="width:min(620px,calc(100vw - 48px))"><div style="display:flex;align-items:center;gap:8px"><b>Load from Google Drive</b><span class="grow"></span><button class="btn" data-x="cancel">Close</button></div><p class="hint">Backups in “' + DRIVE_FOLDER + '”. A note you add or restore stays in sync with its Drive copy (changes made in another browser come here, yours go there); “Load as a copy” makes a separate note. Loading never deletes anything: a note you already have is saved to its Version history before it’s replaced.</p><div class="drlist"><span class="hint">Looking in your Drive…</span></div></div>');
    let files = [];
    try { files = await this.list(); } catch (e) { m.querySelector('.drlist').innerHTML = '<p class="hint" style="color:var(--k-warn)">' + esc(this.errText(e)) + '</p>'; return; }
    const missing = files.filter(f => !this.localFor(f));
    const theirs = files.filter(f => { const id = this.localFor(f); return id && !this.cfg.files[id]; }); // here, but this browser never backed it up or loaded it
    const nAll = missing.length + theirs.length;
    m.querySelector('.drlist').innerHTML = files.length ? (nAll > 1 || theirs.length ? '<div style="margin:0 0 8px"><button class="btn go" data-dl="all">Bring back all ' + nAll + ' note' + (nAll > 1 ? 's' : '') + ' from Drive</button>' + (theirs.length ? '<p class="hint" style="margin:6px 0 0">' + theirs.length + ' of them ' + (theirs.length > 1 ? 'are' : 'is') + ' also here in a different copy (e.g. a demo note); the copy here is saved to Version history first.</p>' : '') + '</div>' : '') +
      files.map((f, k) => { const loc = this.localFor(f); return '<div class="vrow"><b>' + esc(String(f.title || '').replace(/( \[[\w-]{6}\])?\.notebook\.json$/, '')) + '</b><span class="hint">' + esc(fmtDate(f.modifiedTime)) + (loc ? (this.cfg.files[loc] ? ' · you have this note' : ' · a different copy is here') : '') + '</span><span class="grow"></span>' + (loc ? '<button class="btn" data-dl="copy" data-k="' + k + '">Load as a copy</button><button class="btn go" data-dl="replace" data-k="' + k + '">Restore this version</button>' : '<button class="btn go" data-dl="add" data-k="' + k + '">Add to my notes</button>') + '</div>'; }).join('')
      : '<p class="hint">No backups found yet. Turn on “Back up automatically” or click “Back up now”.</p>';
    m.addEventListener('click', async e => {
      const a = e.target.closest('[data-dl]'); if (!a) return; a.disabled = true; const old = a.textContent; a.textContent = 'Loading…';
      try {
        if (a.dataset.dl === 'all') { let n = 0; for (const f of missing) { await this.importBackup(await this.fetchBackup(f.id), 'add', f.id); n++; } for (const f of theirs) { await this.importBackup(await this.fetchBackup(f.id), 'replace', f.id); n++; } m.remove(); toast('Brought back ' + n + ' note' + (n > 1 ? 's' : '') + ' from Google Drive'); return; }
        const f = files[+a.dataset.k]; const j = await this.fetchBackup(f.id); const id = await this.importBackup(j, a.dataset.dl, f.id); m.remove(); openDoc(id);
        toast(a.dataset.dl === 'replace' ? 'Restored from Google Drive — your previous version is in Version history' : 'Loaded from Google Drive');
      } catch (er) { a.disabled = false; a.textContent = old; toast(er && er.code ? this.errText(er) : 'That file couldn’t be loaded (' + ((er && er.message) || 'error') + ')'); }
    });
  },
  localFor(f) { for (const [id, x] of Object.entries(this.cfg.files)) if (x.fileId === f.id && state.docs.has(id) && !state.docs.get(id).trashed) return id; const mm = String(f.title || '').match(/\[([\w-]{6})\]\.notebook\.json$/); if (mm) for (const id of state.docs.keys()) if (id.slice(-6) === mm[1] && !state.docs.get(id).trashed) return id; return null; },
  async fixImages(blocks, images) {
    for (const b of blocks) {
      if (!b.img) continue;
      for (const key of ['asset', 'orig']) {
        const id = b.img[key]; if (!id) continue;
        let ok = false; try { const r = await fetch(BLOB(id), { method: 'HEAD' }); ok = r.ok; } catch (e) {}
        if (ok || !images || !images[id] || !Store.assets) continue;
        try { const r = await this.call('download_file_content', { fileId: images[id] }); const bin = atob(r.content); const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i); const up = await Store.assets.upload(new Blob([bytes], { type: r.mimeType || 'image/png' }), { type: r.mimeType || 'image/png' }); b.img[key] = up.id; this.cfg.images[up.id] = images[id]; } catch (e) {}
      }
    }
  },
  // study data from a backup; a Recall sheet that is already here keeps its cards (the later edit of each card wins)
  async importStudy(id, st) {
    for (const [k, v] of Object.entries(st || {})) { const cur = await StudyDB.get(id, k); StudyDB.put(id, k, k === 'recall' && cur ? window.RecallView.merge(cur, v) : v); }
  },
  async importBackup(j, how, fileId, copyName) {
    const blocks = j.blocks.map(b => Object.assign({}, b));
    await this.fixImages(blocks, j.images);
    let meta = Object.assign({}, j.meta); const existing = state.docs.get(meta.id);
    if (how === 'copy' || (how === 'add' && existing)) { meta = Object.assign(meta, { id: uid('d'), title: (meta.title || 'Untitled') + (copyName || ' (from Drive)'), created: now() }); delete meta.typed; delete meta.from; }
    delete meta.trashed; meta.updated = now();
    if (how === 'replace' && existing) {
      const cur = meta.id === state.docId ? ordered() : await Store.blocksOf(meta.id);
      try { await Store.saveVersion(meta.id, 'Before restoring from Google Drive', cur); } catch (e) {}
      const keep = new Set(blocks.map(b => b.id)); for (const b of cur) if (!keep.has(b.id)) Store.deleteBlock(meta.id, b.id);
    }
    state.docs.set(meta.id, meta); Store.saveDoc(meta);
    for (const b of blocks) Store.saveBlock(meta.id, b, 0);
    await this.importStudy(meta.id, j.study);
    if (fileId && how !== 'copy' && !(how === 'add' && existing)) { this.cfg.files[meta.id] = { fileId, sig: null, csig: this.csig(meta, blocks, j.study), at: now() }; this.saveCfg(); } // linked: kept in sync from now on
    if (Store.mode !== 'db' && Store.local.docs[meta.id]) { Store.local.docs[meta.id].blocks = Object.fromEntries(blocks.map(b => [b.id, clone(b)])); Store.persist(); }
    if (meta.id === state.docId) { // the open note: show the new content now (don't wait for storage to report it back)
      if (state.editing) { state.editing = null; state.field = null; }
      state.blocks = new Map(blocks.map(b => [b.id, clone(b)])); sortOrder(); renderAll();
      $('dtitle').value = meta.title || ''; $('dcourse').value = meta.course || '';
    }
    renderSide(); return meta.id;
  }
};
function fmtAgo(s) { const d = (Date.now() - new Date(s).getTime()) / 1000; return d < 60 ? 'just now' : d < 3600 ? Math.round(d / 60) + ' min ago' : d < 86400 ? Math.round(d / 3600) + ' h ago' : fmtDate(s); }
(function () { // every save marks the note for the next Drive backup
  const sb = Store.saveBlock.bind(Store), sd = Store.saveDoc.bind(Store), db = Store.deleteBlock.bind(Store);
  Store.saveBlock = (d, b, delay) => { sb(d, b, delay); Drive.mark(d); };
  Store.saveDoc = (m) => { sd(m); Drive.mark(m && m.id); };
  Store.deleteBlock = (d, id) => { db(d, id); Drive.mark(d); };
})();
$('driveBtn').addEventListener('click', () => Drive.menu());
window.__nbDrive = Drive; // the web edition's Settings turns backups on/off and starts them
setInterval(() => Drive.render(), 60000);

// ---------------------------------------------------------------- import LaTeX (.tex) — problem sets, notes
const TEX_KIND = { theorem: 'thm', thm: 'thm', lemma: 'lem', lem: 'lem', proposition: 'prop', prop: 'prop', corollary: 'cor', cor: 'cor', conjecture: 'conj', conj: 'conj', definition: 'def', defn: 'def', def: 'def', dfn: 'def',
  example: 'ex', eg: 'ex', remark: 'rmk', rem: 'rmk', motivation: 'motiv', motiv: 'motiv', rmk: 'rmk', note: 'rmk', notation: 'rmk', observation: 'rmk', fact: 'prop', claim: 'claim', proof: 'proof', pf: 'proof',
  problem: 'prob', prob: 'prob', question: 'prob', exercise: 'prob', exer: 'prob', homework: 'prob', task: 'prob', hw: 'prob', solution: 'sol', sol: 'sol', soln: 'sol', answer: 'sol', ans: 'sol', hint: 'rmk', intuition: 'intu', warning: 'warn', summary: 'sum' };
const TEX_MATH_ENVS = new Set(['equation', 'equation*', 'align', 'align*', 'gather', 'gather*', 'multline', 'multline*', 'eqnarray', 'eqnarray*', 'displaymath', 'flalign', 'flalign*', 'alignat', 'alignat*', 'math']);
const TEX_CODE_ENVS = new Set(['verbatim', 'verbatim*', 'lstlisting', 'minted', 'Verbatim', 'code']);
const TEX_LIST_ENVS = new Set(['enumerate', 'itemize', 'description', 'compactenum', 'compactitem', 'parts', 'subparts', 'choices']);
function texMatchBrace(s, i) { if (s[i] !== '{') return -1; let d = 0; for (let k = i; k < s.length; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') { d--; if (!d) return k; } } return -1; }
function texMatchBracket(s, i) { if (s[i] !== '[') return -1; let d = 0; for (let k = i; k < s.length; k++) { const c = s[k]; if (c === '\\') { k++; continue; } if (c === '{') d++; else if (c === '}') d--; else if (c === ']' && d === 0) return k; } return -1; }
function texSkipWs(s, i) { while (i < s.length && /[ \t\n\r]/.test(s[i]) && !(s[i] === '\n' && /^\n[ \t]*\n/.test(s.slice(i)))) i++; return i; }
// read {..} argument at i (after optional spaces); returns [content, nextIndex] or null
function texArg(s, i) { const j = texSkipWs(s, i); if (s[j] === '{') { const e = texMatchBrace(s, j); if (e < 0) return null; return [s.slice(j + 1, e), e + 1]; } if (s[j] === '\\') { const m = s.slice(j).match(/^\\([A-Za-z]+|.)/); return [m[0], j + m[0].length]; } if (s[j] && /\S/.test(s[j])) return [s[j], j + 1]; return null; }
function texOpt(s, i) { const j = texSkipWs(s, i); if (s[j] === '[') { const e = texMatchBracket(s, j); if (e > 0) return [s.slice(j + 1, e), e + 1]; } return null; }
function texStripComments(src) { return src.replace(/\r/g, '').split('\n').map(l => { for (let i = 0; i < l.length; i++) { if (l[i] === '\\') { i++; continue; } if (l[i] === '%') return l.slice(0, i).replace(/\s+$/, '') + (i === 0 ? '\u0000' : ''); } return l; }).filter(l => l !== '\u0000').join('\n'); }
// \newcommand etc. → {name: {n, opt, body}}
function texMacros(src) {
  const defs = {}; let m; const re = /\\(?:re)?newcommand\*?|\\providecommand\*?|\\DeclareMathOperator\*?|\\DeclareRobustCommand\*?|\\def(?=\\)/g;
  while ((m = re.exec(src))) {
    let i = m.index + m[0].length; const op = m[0].startsWith('\\DeclareMathOperator'); let name, n = 0, opt = null, body;
    if (m[0] === '\\def') { const nm = src.slice(i).match(/^\\([A-Za-z]+)((?:#\d)*)/); if (!nm) continue; name = nm[1]; n = (nm[2].match(/#/g) || []).length; i += nm[0].length; const a = texArg(src, i); if (!a) continue; body = a[0]; re.lastIndex = a[1]; defs[name] = { n, body }; continue; }
    const a1 = texArg(src, i); if (!a1) continue; name = a1[0].replace(/^\\/, ''); if (!/^[A-Za-z]+$/.test(name)) continue; i = a1[1];
    if (op) { const b = texArg(src, i); if (!b) continue; defs[name] = { n: 0, body: '\\operatorname' + (m[0].endsWith('*') ? '*' : '') + '{' + b[0] + '}' }; re.lastIndex = b[1]; continue; }
    const o1 = texOpt(src, i); if (o1) { n = +o1[0] || 0; i = o1[1]; const o2 = texOpt(src, i); if (o2) { opt = o2[0]; i = o2[1]; } }
    const b = texArg(src, i); if (!b) continue; defs[name] = { n, opt, body: b[0] }; re.lastIndex = b[1];
  }
  return defs;
}
function texExpand(s, defs) {
  const names = Object.keys(defs); if (!names.length) return s;
  const re = new RegExp('\\\\(' + names.sort((a, b) => b.length - a.length).join('|') + ')(?![A-Za-z])', 'g');
  for (let pass = 0; pass < 6; pass++) {
    let changed = false;
    s = s.replace(re, (all, nm, off, str) => all + '\u0001'); // mark positions
    let out = '', i = 0;
    while (i < s.length) {
      const k = s.indexOf('\u0001', i); if (k < 0) { out += s.slice(i); break; }
      const start = s.lastIndexOf('\\', k); const nm = s.slice(start + 1, k); out += s.slice(i, start); let j = k + 1; const d = defs[nm]; const args = [];
      let ok = true; if (d.n) { let first = 0; if (d.opt != null) { const o = texOpt(s, j); if (o) { args.push(o[0]); j = o[1]; } else args.push(d.opt); first = 1; } for (let a = first; a < d.n; a++) { const r = texArg(s, j); if (!r) { ok = false; break; } args.push(r[0]); j = r[1]; } }
      if (!ok) { out += '\\' + nm; i = k + 1; continue; }
      let body = d.body.replace(/#(\d)/g, (x, q) => args[+q - 1] != null ? args[+q - 1] : ''); if (/^[A-Za-z]/.test(s[j] || '') && /\\[A-Za-z]+$/.test(body)) body += ' ';
      out += body; i = j; changed = true;
    }
    s = out; if (!changed) break;
  }
  return s.replace(/\u0001/g, '');
}
// inline LaTeX → note text ($…$ math, *bold*, _italic_, __underline__, `code`)
function texInline(s, refs) {
  let out = '', i = 0;
  const fmt = { textbf: ['*', '*'], emph: ['_', '_'], textit: ['_', '_'], textsl: ['_', '_'], underline: ['__', '__'], uline: ['__', '__'], texttt: ['`', '`'], textsc: ['', ''], textrm: ['', ''], textsf: ['', ''], textnormal: ['', ''], mbox: ['', ''], text: ['', ''], textup: ['', ''], hbox: ['', ''], textmd: ['', ''] };
  const sym = { hfill: '\u2003', hss: '', ldots: '…', dots: '…', textellipsis: '…', LaTeX: 'LaTeX', TeX: 'TeX', S: '§', P: '¶', copyright: '©', textendash: '–', textemdash: '—', textbackslash: '\\', '%': '%', '&': '&', '#': '#', '_': '_', '{': '{', '}': '}', ' ': ' ', ',': ' ', ';': ' ', quad: ' ', qquad: '  ', '\\': '\n', newline: '\n', linebreak: '\n', par: '\n\n', textasciitilde: '~', textless: '<', textgreater: '>', '$': '\\$' };
  const DECL = { bf: '*', bfseries: '*', it: '_', itshape: '_', em: '_', sl: '_', slshape: '_', tt: '`', ttfamily: '`' };
  const wrapDecl = (mk, rest) => { const t = texInline(rest, refs); const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0]; const core = t.trim(); return core ? lead + mk + core + mk + trail : t; };
  const drop = new Set(['noindent', 'indent', 'centering', 'raggedright', 'raggedleft', 'small', 'large', 'Large', 'LARGE', 'huge', 'Huge', 'normalsize', 'footnotesize', 'scriptsize', 'tiny', 'smallskip', 'medskip', 'bigskip', 'newpage', 'clearpage', 'pagebreak', 'vfill', 'strut', 'null', 'maketitle', 'tableofcontents', 'item', 'nobreak', 'allowbreak', 'bfseries', 'itshape', 'normalfont', 'rmfamily', 'ttfamily', 'sffamily', 'selectfont', 'protect', 'relax', 'leavevmode', 'sloppy', 'ignorespaces', 'thispagestyle', 'pagestyle']);
  const dropArg = new Set(['label', 'vspace', 'hspace', 'vspace*', 'hspace*', 'index', 'thispagestyle', 'pagestyle', 'setlength', 'addtolength', 'phantomsection', 'pagenumbering', 'color', 'setcounter', 'addcontentsline', 'bibliographystyle', 'bibliography']);
  while (i < s.length) {
    const c = s[i];
    if (c === '$') { const dbl = s[i + 1] === '$'; const L = dbl ? 2 : 1; let j = i + L; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\' && (!dbl || s[j + 1] === '$'))) j++; const m = texMathClean(s.slice(i + L, j)); out += dbl ? '$ ' + m + ' $' : '$' + m + '$'; i = j + L; continue; }
    if (c === '\\' && (s[i + 1] === '(' || s[i + 1] === '[')) { const close = s[i + 1] === '(' ? '\\)' : '\\]'; const j = s.indexOf(close, i + 2); if (j > 0) { const m = texMathClean(s.slice(i + 2, j)); out += s[i + 1] === '(' ? '$' + m + '$' : '$ ' + m + ' $'; i = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); if (!mm) { i++; continue; } const nm = mm[1]; let j = i + mm[0].length;
      if (DECL[nm] != null) { if (s[texSkipWs(s, j)] === '{') { const a = texArg(s, j); out += wrapDecl(DECL[nm], a[0]); i = a[1]; continue; } out += wrapDecl(DECL[nm], s.slice(j)); break; }
      if (/^(hbox|vbox|vtop|mbox|makebox|framebox|fbox|parbox|raisebox|centerline|leftline|rightline)$/.test(nm)) { let k = j; const tm = s.slice(k).match(/^\s*(?:to|spread)\s*-?[\d.]+\s*[a-z]{2}/); if (tm) k += tm[0].length; while (true) { const o = texOpt(s, k); if (!o || s[texSkipWs(s, k)] !== '[') break; k = o[1]; } if (nm === 'parbox' || nm === 'raisebox') { const w = texArg(s, k); if (w) k = w[1]; } const a = texArg(s, k); if (a) { const t = texInline(a[0], refs); out += (nm === 'hbox' || nm === 'centerline' ? t.trim() + '\n' : t); i = a[1]; continue; } i = k; continue; }
      if (fmt[nm]) { const a = texArg(s, j); if (a) { const inner = texInline(a[0], refs).trim(); out += inner ? fmt[nm][0] + inner + fmt[nm][1] : ''; i = a[1]; continue; } }
      if (nm === 'ref' || nm === 'eqref' || nm === 'cref' || nm === 'Cref' || nm === 'autoref' || nm === 'pageref') { const a = texArg(s, j); if (a) { out += '\u0002' + a[0].split(',')[0].trim() + '\u0003'; i = a[1]; continue; } }
      if (nm === 'cite' || nm === 'citep' || nm === 'citet') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); out += '[' + (a ? a[0] : '') + (o ? ', ' + o[0] : '') + ']'; i = a ? a[1] : j; continue; }
      if (nm === 'multicolumn' || nm === 'multirow') { const a1 = texArg(s, j); const a2 = a1 && texArg(s, a1[1]); const a3 = a2 && texArg(s, a2[1]); if (a3) { out += texInline(a3[0], refs); i = a3[1]; continue; } }
      if (nm === 'url') { const a = texArg(s, j); if (a) { out += a[0]; i = a[1]; continue; } }
      if (nm === 'href') { const a = texArg(s, j); const b = a && texArg(s, a[1]); if (b) { out += texInline(b[0], refs) + ' (' + a[0] + ')'; i = b[1]; continue; } }
      if (nm === 'footnote') { const a = texArg(s, j); if (a) { out += ' (' + texInline(a[0], refs).trim() + ')'; i = a[1]; continue; } }
      if (nm === 'textcolor' || nm === 'colorbox') { const a = texArg(s, j); const b = a && texArg(s, a[1]); if (b) { out += texInline(b[0], refs); i = b[1]; continue; } }
      if (nm === 'hl' || nm === 'hlc') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { out += '==' + texInline(a[0], refs) + '=='; i = a[1]; continue; } }
      if (nm === 'includegraphics') { const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); out += '[image: ' + (a ? a[0] : '') + ']'; i = a ? a[1] : j; continue; }
      if (nm === 'paragraph' || nm === 'subparagraph') { const st = s[j] === '*' ? j + 1 : j; const a = texArg(s, st); if (a) { out += '*' + texInline(a[0], refs).trim() + '* '; i = a[1]; continue; } }
      if (dropArg.has(nm)) { let k = j; const o = texOpt(s, k); if (o) k = o[1]; const a = texArg(s, k); i = a ? a[1] : k; if (nm === 'setlength' || nm === 'addtolength' || nm === 'setcounter') { const b = texArg(s, i); if (b) i = b[1]; } continue; }
      if (sym[nm] != null) { out += sym[nm]; i = j; if (/^[A-Za-z]/.test(nm) && s[i] === ' ' ) i++; continue; }
      if (drop.has(nm)) { i = j; while (s[i] === ' ') i++; continue; }
      if (/^[`'^"~=.uvHtcdbk]$/.test(nm)) { const a = texArg(s, j); const ch = a ? a[0] : ''; out += ch.normalize ? ({ "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327' }[nm] ? (ch + { "'": '\u0301', '`': '\u0300', '^': '\u0302', '"': '\u0308', '~': '\u0303', '=': '\u0304', '.': '\u0307', u: '\u0306', v: '\u030C', H: '\u030B', c: '\u0327' }[nm]).normalize('NFC') : ch) : ch; i = a ? a[1] : j; continue; }
      // unknown command: keep its argument text, drop the command
      const a = s[texSkipWs(s, j)] === '{' ? texArg(s, j) : null; if (a) { out += texInline(a[0], refs); i = a[1]; } else i = j;
      continue;
    }
    if (c === '{') { const e = texMatchBrace(s, i); if (e > 0) { const inner = s.slice(i + 1, e); out += texInline(inner, refs); i = e + 1; continue; } i++; continue; }
    if (c === '}') { i++; continue; }
    if (c === '\n' || c === '\t') { out += ' '; i++; continue; }
    if (c === '~') { out += ' '; i++; continue; }
    if (c === '`' && s[i + 1] === '`') { out += '“'; i += 2; continue; }
    if (c === "'" && s[i + 1] === "'") { out += '”'; i += 2; continue; }
    if (c === '`') { out += '‘'; i++; continue; }
    if (c === '-' && s[i + 1] === '-' && s[i + 2] === '-') { out += '—'; i += 3; continue; }
    if (c === '-' && s[i + 1] === '-') { out += '–'; i += 2; continue; }
    if (c === '*' || (c === '_' && false)) { out += '\\*'.slice(1); i++; continue; }
    out += c; i++;
  }
  out = out.split(/(\$[^$]*\$)/).map((seg, k) => k % 2 ? seg : seg.replace(/(\d)\/(\d)/g, '$1\u2044$2')).join('');
  return out.split('\n').map(l => l.replace(/^[\s\u2003]+|[\s\u2003]+$/g, m => m.replace(/\u2003/g, '')).replace(/\s*\u2003[\s\u2003]*/g, ' — ')).join('\n').replace(/([^\s_*])([_*]{1,2})(?=[—–])/g, '$1$2 ').replace(/([—–])(?=[_*][^\s])/g, '$1 ');
}
function texMathClean(m) { return m.replace(/\\(?:label|tag\*?)\s*\{[^}]*\}/g, '').replace(/\\(?:nonumber|notag)\b/g, '').replace(/\s*\n\s*/g, ' ').trim(); }
// one display: lines → math block text (newline-separated rows, & kept)
function texDisplay(body, env) {
  let m = body.replace(/\\(?:label|tag\*?)\s*\{[^}]*\}/g, '').replace(/\\(?:nonumber|notag)\b/g, '');
  const inner = m.match(/^\s*\\begin\{(aligned|split|gathered|alignedat)\}(?:\{\d+\})?([\s\S]*)\\end\{\1\}\s*$/); if (inner) m = inner[2];
  if (/^alignat/.test(env || '')) m = m.replace(/^\s*\{\d+\}/, '');
  const rows = []; let depth = 0, cur = '';
  for (let i = 0; i < m.length; i++) { const c = m[i]; if (c === '\\' && m[i + 1] === '\\' && depth === 0) { rows.push(cur); cur = ''; i++; const o = m.slice(i + 1).match(/^\s*\[[^\]]*\]/); if (o) i += o[0].length; continue; } if (c === '\\') { cur += c + (m[i + 1] || ''); i++; continue; } if (c === '{') depth++; if (c === '}') depth--; if (/\\begin\{/.test(m.slice(i, i + 7))) { /* nested env rows stay */ } cur += c; }
  rows.push(cur);
  // keep nested matrices etc. intact: re-join rows that are inside a \begin…\end
  const out = []; let open = 0, buf = '';
  for (const r of rows) { buf = buf ? buf + ' \\\\ ' + r : r; open += (r.match(/\\begin\{/g) || []).length - (r.match(/\\end\{/g) || []).length; if (open <= 0) { out.push(buf); buf = ''; open = 0; } }
  if (buf) out.push(buf);
  return out.map(r => r.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('\n');
}
// block-level parse → items {type:'p'|'math'|'h1'|'h2'|'h3'|'box'|'list'|'code'|'table', ...}
function texItems(s, ctx, depth) {
  const items = []; let buf = ''; depth = depth || 0;
  const flush = () => { const t = buf.trim(); buf = ''; if (t) items.push({ type: 'p', tex: t, labels: [] }); };
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(i))) { flush(); i = s.slice(i).match(/^\n[ \t]*(?:\n[ \t]*)+/)[0].length + i; continue; }
    if (c === '$' && s[i + 1] !== '$') { let j = i + 1; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\')) j++; buf += s.slice(i, j + 1); i = j + 1; continue; }
    if (c === '$' && s[i + 1] === '$') { const j = s.indexOf('$$', i + 2); if (j > 0) { flush(); items.push({ type: 'math', text: texDisplay(s.slice(i + 2, j)), labels: (s.slice(i + 2, j).match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); const nm = mm ? mm[1] : '';
      if (nm === '[') { const j = s.indexOf('\\]', i + 2); if (j > 0) { flush(); const body = s.slice(i + 2, j); items.push({ type: 'math', text: texDisplay(body), labels: (body.match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = j + 2; continue; } }
      if (nm === '(') { const j = s.indexOf('\\)', i + 2); if (j > 0) { buf += s.slice(i, j + 2); i = j + 2; continue; } }
      if (nm === 'verb' || nm === 'verb*') { const d = s[i + mm[0].length]; const j = s.indexOf(d, i + mm[0].length + 1); if (j > 0) { buf += '\\texttt{' + s.slice(i + mm[0].length + 1, j).replace(/([{}])/g, '') + '}'; i = j + 1; continue; } }
      const sec = { part: 'h1', chapter: 'h1', section: 'h1', subsection: 'h2', subsubsection: 'h3', 'part*': 'h1', 'chapter*': 'h1', 'section*': 'h1', 'subsection*': 'h2', 'subsubsection*': 'h3' }[nm];
      if (sec) { let j = i + mm[0].length; const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { flush(); const it = { type: sec, tex: a[0], labels: [] }; items.push(it); i = a[1]; const lb = s.slice(i).match(/^\s*\\label\{([^}]*)\}/); if (lb) { it.labels.push(lb[1]); i += lb[0].length; } continue; } }
      if (nm === 'label' && items.length && !buf.trim()) { const a = texArg(s, i + 6); if (a) { items[items.length - 1].labels.push(a[0]); i = a[1]; continue; } }
      if (nm === 'begin') {
        const a = texArg(s, i + 6); if (a) {
          const env = a[0].trim(); let j = a[1];
          // find the matching \end{env}
          const reB = new RegExp('\\\\(begin|end)\\s*\\{' + env.replace(/[*]/g, '\\*') + '\\}', 'g'); reB.lastIndex = j; let d = 1, mt, endAt = -1, endLen = 0;
          while ((mt = reB.exec(s))) { if (mt[1] === 'begin') d++; else if (!--d) { endAt = mt.index; endLen = mt[0].length; break; } }
          if (endAt < 0) { buf += s.slice(i, j); i = j; continue; }
          let body = s.slice(j, endAt); const next = endAt + endLen; const base = env.replace(/\*$/, '');
          const kind = ctx.kinds[base] || ctx.kinds[env];
          if (env === 'document') { flush(); items.push(...texItems(body, ctx, depth)); i = next; continue; }
          if (TEX_MATH_ENVS.has(env)) { flush(); items.push({ type: 'math', text: texDisplay(body, env), labels: (body.match(/\\label\{([^}]*)\}/g) || []).map(x => x.slice(7, -1)) }); i = next; continue; }
          if (TEX_CODE_ENVS.has(env)) { flush(); body = body.replace(/^\s*\[[^\]]*\]/, '').replace(/^\{[^}]*\}/, ''); items.push({ type: 'code', text: body.replace(/^\n/, '').replace(/\s+$/, ''), labels: [] }); i = next; continue; }
          if (TEX_LIST_ENVS.has(base)) { const o = texOpt(body, 0); let opt = ''; if (o && /^\s*\[/.test(body)) { opt = o[0]; body = body.slice(o[1]); } flush(); items.push({ type: 'list', env: base, opt, depth, items: texSplitItems(body).map(x => ({ label: x.label, items: texItems(x.body, ctx, depth + 1) })), labels: [] }); i = next; continue; }
          if (/^(tabular|tabularx|array|longtable)\*?$/.test(env)) { flush(); body = body.replace(/^\s*(\{[^}]*\})?\s*\{(?:[^{}]|\{[^{}]*\})*\}/, ''); const rows = body.split(/\\\\(?:\s*\[[^\]]*\])?/).map(r => r.replace(/\\(?:hline|toprule|midrule|bottomrule|cline\{[^}]*\})/g, '').trim()).filter(Boolean).map(r => r.split(/(?<!\\)&/).map(x => texInline(x.trim(), ctx.refs).trim())); if (rows.length) items.push({ type: 'table', rows, labels: [] }); i = next; continue; }
          if (/^(figure|table|wrapfigure)\*?$/.test(env)) { flush(); const tb = body.match(/\\begin\{tabular[\s\S]*\\end\{tabular\}/); if (tb) items.push(...texItems(tb[0], ctx, depth)); const cap = body.match(/\\caption(?:\[[^\]]*\])?\{([\s\S]*?)\}\s*(?:\\label|\\end|$)/); const g = body.match(/\\includegraphics(?:\[[^\]]*\])?\{([^}]*)\}/); if (g || cap) items.push({ type: 'p', tex: '\\textit{[' + (g ? 'Figure: ' + g[1] : 'Table') + (cap ? ' — ' + cap[1] : '') + ']}', labels: [] }); i = next; continue; }
          if (kind) { flush(); let title = ''; const o = texOpt(body, 0); if (o && /^\s*\[/.test(body)) { title = o[0]; body = body.slice(o[1]); } const labels = []; body = body.replace(/^\s*\\label\{([^}]*)\}/, (x, l) => { labels.push(l); return ''; }); items.push({ type: 'box', kind, env: base, title, items: texItems(body, ctx, depth + 1), labels }); i = next; continue; }
          // any other environment (center, quote, minipage, …): keep its contents
          flush(); body = body.replace(/^\s*(\[[^\]]*\]|\{[^}]*\})+/, ''); items.push(...texItems(body, ctx, depth)); i = next; continue;
        }
      }
      if (mm) { buf += mm[0]; i += mm[0].length; continue; }
    }
    buf += c; i++;
  }
  flush();
  return items;
}
function texSplitItems(body) {
  const out = []; let cur = null, i = 0, depth = 0, envD = 0, start = 0;
  const push = (end) => { if (cur) { cur.body = body.slice(cur.from, end); out.push(cur); } };
  while (i < body.length) {
    const c = body[i];
    if (c === '\\') {
      const mm = body.slice(i).match(/^\\([A-Za-z]+|.)/); const nm = mm[1];
      if (nm === 'begin') envD++; else if (nm === 'end') envD--;
      if (nm === 'item' && depth === 0 && envD === 0) { push(i); let j = i + mm[0].length; let label = null; const o = texOpt(body, j); if (o && body[texSkipWs(body, j)] === '[') { label = texInline(o[0]).trim(); j = o[1]; } cur = { label, from: j }; i = j; continue; }
      i += mm[0].length; continue;
    }
    if (c === '{') depth++; else if (c === '}') depth--;
    i++;
  }
  push(body.length);
  return out;
}
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi', 'xvii', 'xviii', 'xix', 'xx'];
function texLabelFor(list, k) {
  const o = list.opt || ''; const n = k + 1;
  const pat = (o.match(/label\s*=\s*\{?([^,}]*)/) || [])[1] || (/^[^=]*$/.test(o) ? o : '');
  const sub = (p) => p.replace(/\\alph\*?/, String.fromCharCode(96 + n)).replace(/\\Alph\*?/, String.fromCharCode(64 + n)).replace(/\\roman\*?/, ROMAN[k] || n).replace(/\\Roman\*?/, (ROMAN[k] || '' + n).toUpperCase()).replace(/\\arabic\*?/, n).replace(/[{}]/g, '');
  if (pat && /\\(alph|Alph|roman|Roman|arabic)/.test(pat)) return sub(pat).trim();
  if (pat && /^\(?[aAiI1][.)]?\)?$/.test(pat.trim())) { const p = pat.trim(); const ch = p.replace(/[().]/g, ''); const v = ch === 'a' ? String.fromCharCode(96 + n) : ch === 'A' ? String.fromCharCode(64 + n) : ch === 'i' ? ROMAN[k] : ch === 'I' ? (ROMAN[k] || '').toUpperCase() : '' + n; return p.replace(ch, v); }
  if (list.env === 'parts') return '(' + String.fromCharCode(96 + n) + ')';
  if (list.env === 'subparts') return '(' + (ROMAN[k] || n) + ')';
  if (list.depth >= 1 && /enumerate|compactenum/.test(list.env)) return list.depth >= 2 ? '(' + (ROMAN[k] || n) + ')' : '(' + String.fromCharCode(96 + n) + ')';
  return null;
}
// items inside a box → the box's note text
function texItemsToNote(items, ctx) {
  const parts = [];
  for (const it of items) {
    if (it.type === 'p') parts.push(texInline(it.tex, ctx.refs).split(/\n{2,}/).map(x => x.split('\n').map(l => l.replace(/ {2,}/g, ' ').trim()).filter(Boolean).join('\n')).filter(Boolean).join('\n\n'));
    else if (it.type === 'math') parts.push('$ ' + (it.text.includes('\n') ? '\\begin{aligned}' + it.text.split('\n').map(r => r.includes('&') ? r : '&' + r).join(' \\\\ ') + '\\end{aligned}' : it.text) + ' $');
    else if (/^h\d$/.test(it.type)) parts.push('*' + texInline(it.tex, ctx.refs).trim() + '*');
    else if (it.type === 'code') parts.push(it.text.split('\n').map(l => '`' + l + '`').join('\n'));
    else if (it.type === 'table') parts.push(it.rows.map(r => r.join(' | ')).join('\n'));
    else if (it.type === 'box') { const K = KINDS[it.kind] || { label: it.env }; const inner = texItemsToNote(it.items, ctx); parts.push('_' + (it.kind === 'proof' ? (it.title ? texInline(it.title, ctx.refs).trim() : 'Proof') : K.label + (it.title ? ' (' + texInline(it.title, ctx.refs).trim() + ')' : '')) + '._ ' + inner); }
    else if (it.type === 'list') parts.push(texListToNote(it, ctx));
  }
  return parts.filter(Boolean).join('\n\n');
}
function texListToNote(list, ctx) {
  const lines = []; const numbered = /enumerate|compactenum|parts|subparts|choices/.test(list.env); const custom = list.items.some(x => x.label != null) || (numbered && texLabelFor(list, 0));
  list.items.forEach((x, k) => {
    const body = texItemsToNote(x.items, ctx).replace(/\n\n+/g, '\n');
    if (custom) { const lab = x.label != null ? x.label : texLabelFor(list, k) || (numbered ? (k + 1) + '.' : '•'); lines.push((list.env === 'description' && x.label ? '*' + lab + '*' : lab) + ' ' + body); }
    else lines.push((numbered ? (k + 1) + '. ' : '- ') + body.replace(/\n/g, ' '));
  });
  return custom ? lines.join('\n\n') : lines.join('\n');
}
// whole document → { title, author, blocks:[spec] }
// split the body into top-level pieces (paragraphs, environments, displays, headings) without expanding macros
function texChunks(s) {
  const out = []; let st = 0, i = 0;
  const cut = (a, b) => { const t = s.slice(a, b); if (t.trim()) out.push(t); };
  while (i < s.length) {
    const c = s[i];
    if (c === '\n' && /^\n[ \t]*\n/.test(s.slice(i))) { cut(st, i); i += s.slice(i).match(/^\n[ \t]*(?:\n[ \t]*)+/)[0].length; st = i; continue; }
    if (c === '$' && s[i + 1] !== '$') { let j = i + 1; while (j < s.length && !(s[j] === '$' && s[j - 1] !== '\\')) j++; i = j + 1; continue; }
    if (c === '$' && s[i + 1] === '$') { const j = s.indexOf('$$', i + 2); if (j > 0) { cut(st, i); cut(i, j + 2); i = st = j + 2; continue; } }
    if (c === '\\') {
      const mm = s.slice(i).match(/^\\([A-Za-z]+\*?|.)/); const nm = mm ? mm[1] : '';
      if (nm === '[') { const j = s.indexOf('\\]', i + 2); if (j > 0) { cut(st, i); cut(i, j + 2); i = st = j + 2; continue; } }
      if (/^(part|chapter|section|subsection|subsubsection)\*?$/.test(nm)) { let j = i + mm[0].length; const o = texOpt(s, j); if (o) j = o[1]; const a = texArg(s, j); if (a) { cut(st, i); let e = a[1]; const lb = s.slice(e).match(/^\s*\\label\{[^}]*\}/); if (lb) e += lb[0].length; cut(i, e); i = st = e; continue; } }
      if (nm === 'begin') { const a = texArg(s, i + 6); if (a) { const env = a[0].trim(); const reB = new RegExp('\\\\(begin|end)\\s*\\{' + env.replace(/[*]/g, '\\*') + '\\}', 'g'); reB.lastIndex = a[1]; let d = 1, mt, end = -1; while ((mt = reB.exec(s))) { if (mt[1] === 'begin') d++; else if (!--d) { end = mt.index + mt[0].length; break; } } if (end > 0) { cut(st, i); cut(i, end); i = st = end; continue; } } }
      i += mm ? mm[0].length : 1; continue;
    }
    i++;
  }
  cut(st, s.length);
  return out;
}
function texSigOf(b) { return JSON.stringify([b.type, b.kind || '', b.text || '', b.title || '', b.rows || null, b.no || '']); }
function texToBlocks(src, opts) {
  opts = opts || {};
  src = texStripComments(src);
  const pre = src.includes('\\begin{document}') ? src.slice(0, src.indexOf('\\begin{document}')) : '';
  let body = src.includes('\\begin{document}') ? src.slice(src.indexOf('\\begin{document}') + 16, src.includes('\\end{document}') ? src.indexOf('\\end{document}') : undefined) : src;
  const defs = Object.assign({ indep: { n: 0, body: '\\perp\\!\\!\\!\\perp' }, independent: { n: 0, body: '\\perp\\!\\!\\!\\perp' }, iid: { n: 0, body: '\\overset{\\text{iid}}{\\sim}' } }, texMacros(pre + '\n' + body));
  for (const d of Object.values(defs)) d.body = d.body.replace(/\\mbox\s*\{\s*\\boldmath\s*\$([^$]*)\$\s*\}/g, '\\boldsymbol{$1}').replace(/\\boldmath\s*\$([^$]*)\$/g, '\\boldsymbol{$1}');
  // \newtheorem{env}{Label} → kind
  const kinds = Object.assign({}, TEX_KIND); let m; const reT = /\\(?:newtheorem|declaretheorem|newmdtheoremenv|newtcbtheorem)\*?\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}\s*(?:\[[^\]]*\])?\s*(?:\{([^}]*)\})?/g;
  while ((m = reT.exec(pre + body))) { const env = m[1].trim(); const label = (m[2] || env).toLowerCase().replace(/[^a-z ]/g, '').trim(); const k = TEX_KIND[label] || TEX_KIND[label.split(' ')[0]] || TEX_KIND[env.toLowerCase()]; if (k) kinds[env] = k; else if (!kinds[env]) kinds[env] = 'rmk'; }
  const title = ((pre + body).match(/\\title\s*(?:\[[^\]]*\])?\s*\{([\s\S]*?)\}\s*(?:\n|\\)/) || [])[1];
  const author = ((pre + body).match(/\\author\s*\{([^}]*)\}/) || [])[1];
  body = body.replace(/\\(?:re)?newcommand\*?\s*\{?\\[A-Za-z]+\}?(?:\s*\[[^\]]*\]){0,2}\s*\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\}/g, '').replace(/\\newtheorem\*?\{[^}]*\}(?:\[[^\]]*\])?\{[^}]*\}(?:\[[^\]]*\])?/g, '').replace(/\\(?:title|author|date)\s*\{(?:[^{}]|\{[^{}]*\})*\}/g, '');
  const ctx = { kinds, refs: true };
  const specs = []; const lab = {}; let orphan = '';
  let chunkRaw = null, chunkFirst = true;
  const mk = (spec, labels) => { spec.id = uid('b'); (labels || []).forEach(l => lab[l] = spec.id); if (chunkRaw != null) { if (chunkFirst) { spec.tex = chunkRaw; if (orphan) { spec.texPre = orphan; orphan = ''; } chunkFirst = false; } else spec.texPart = 1; } specs.push(spec); return spec; };
  const tidy = (t) => t.replace(/[ \t]*\n[ \t]*/g, ' ').replace(/ {2,}/g, ' ').trim();
  const items = [];
  texChunks(body).forEach((ch, ci) => { const its = texItems(texExpand(ch, defs), ctx, 0); its.forEach(x => { x.chunk = ch; x.ci = ci; }); if (!its.length) its.push({ type: 'nil', chunk: ch, ci, labels: [] }); items.push(...its); });
  let lastChunk = null, lastCi = -1;
  for (const it of items) {
    if (it.ci !== lastCi) { lastCi = it.ci; const n0 = specs.length; if (lastChunk != null && chunkFirst) orphan += (orphan ? '\n\n' : '') + lastChunk.trim(); lastChunk = it.chunk; chunkRaw = it.chunk.trim(); chunkFirst = true; }
    if (it.type === 'nil') continue;
    if (it.type === 'p') { const t = texInline(it.tex, ctx.refs); const paras = t.split(/\n{2,}/).map(x => x.split('\n').map(tidy).filter(Boolean).join('\n')).filter(Boolean); paras.forEach((p, k) => mk({ type: 'p', text: p }, k ? [] : it.labels)); }
    else if (/^h\d$/.test(it.type)) mk({ type: it.type, text: tidy(texInline(it.tex, ctx.refs)) }, it.labels);
    else if (it.type === 'math') mk({ type: 'math', text: it.text }, it.labels);
    else if (it.type === 'code') mk({ type: 'code', text: it.text, lang: '' }, it.labels);
    else if (it.type === 'table') mk({ type: 'table', rows: it.rows }, it.labels);
    else if (it.type === 'list') mk({ type: 'p', text: texListToNote(it, ctx) }, it.labels);
    else if (it.type === 'box') {
      let title = it.title ? tidy(texInline(it.title, ctx.refs)) : '';
      if (it.kind === 'proof') { title = title.replace(/^proof\s*/i, ''); if (title && !/^of\b/i.test(title)) title = '(' + title + ')'; if (/^\(.*\)$/.test(title)) title = title.slice(1, -1); }
      // a labelled equation or a table inside the box: the box is split around it (box text → numbered equation / table → box text),
      // so the equation keeps its number and \eqref points at it, not at the box
      const segs = [[]]; for (const x of it.items) { if ((x.type === 'math' && x.labels && x.labels.length) || x.type === 'table') segs.push(x, []); else segs[segs.length - 1].push(x); }
      const K = KINDS[it.kind] || {}; let first = true; const grp = segs.length > 1 ? uid('g') : null; const mkG = (sp, l) => { if (grp) sp._grp = grp; return mk(sp, l); };
      for (const seg of segs) {
        if (!Array.isArray(seg)) { if (seg.type === 'math') mkG({ type: 'math', text: seg.text }, seg.labels); else mkG({ type: 'table', rows: seg.rows }, seg.labels); continue; }
        if (!first && !seg.length) continue;
        const all = []; const walk = (xs) => xs.forEach(x => { (x.labels || []).forEach(l => all.push(l)); if (x.items) walk(x.items); }); walk(seg);
        if (!first && K.num && !(it.kind === 'prob' && title && /^\d+(\.\d+)*[a-z]?$/.test(title))) { const t = texItemsToNote(seg, ctx); if (t.trim()) mkG({ type: 'p', text: t }, all); continue; } // the rest of a numbered statement: text (a second box would get a new number)
        const sp = { type: 'box', kind: it.kind, text: texItemsToNote(seg, ctx) }; if (title && first) sp.title = title;
        if (it.kind === 'prob' && title && /^\d+(\.\d+)*[a-z]?$/.test(title)) { sp.no = title; delete sp.title; }
        if (first && it.kind === 'rmk' && it.env && !/^(remark|rem|rmk)$/i.test(it.env) && !title) sp.title = it.env.replace(/^./, c => c.toUpperCase());
        if (!first && it.kind === 'proof') sp.title = 'continued';
        mkG(sp, (first ? it.labels : []).concat(all)); first = false;
      }
    }
  }
  if (lastChunk != null && chunkFirst) orphan += (orphan ? '\n\n' : '') + lastChunk.trim();
  const post = orphan; chunkRaw = null;
  // "8.3 (Title)" / "Problem 3. …" paragraphs → Problem boxes (only when the file has no problem environments)
  if (!specs.some(x => x.type === 'box' && x.kind === 'prob')) {
    const reP = /^\s*\*?_?(?:(Problem|Exercise|Question|Prob\.?|Ex\.?|Q)\s*#?\s*)?(\d+(?:\.\d+)*[a-z]?)(?:\s*\(([a-z])\))?[.):]?_?\*?(?:\s+|$)([\s\S]*)$/i;
    for (const sp of specs) {
      if (sp.type !== 'p' || !sp.text) continue; const m = sp.text.match(reP); if (!m) continue; const word = !!m[1], dotted = /\./.test(m[2]);
      let rest = m[4].trim(); let title = '';
      const tm = rest.match(/^\(\s*([^()]*(?:\([^()]*\)[^()]*)*)\s*\)\s*([\s\S]*)$/); if (tm) { title = tm[1].replace(/^[*_]+|[*_]+$/g, '').trim(); rest = tm[2].replace(/^[.:]?\s*[*_]{0,2}\s*/, '').trim(); }
      else { const bm = rest.match(/^\*([^*]+)\*\s*([\s\S]*)$/); if (bm && (word || dotted)) { title = bm[1].replace(/[.:]\s*$/, ''); rest = bm[2]; } }
      if (!(word || (dotted && (title || rest.length > 15)))) continue;
      sp.type = 'box'; sp.kind = 'prob'; sp.no = m[2] + (m[3] ? '(' + m[3] + ')' : ''); if (title) sp.title = title; sp.text = rest; delete sp.tex; delete sp.texPart;
    }
  }
  let guess = '';
  if (!title) { const all = specs.slice(0, 4).map(x => (x.text || '')).join(' ').replace(/[*_`]/g, ''); const hw = all.match(/\b(Homework|Problem Set|Pset|PSet|Assignment|HW|Exam|Midterm|Quiz|Worksheet|Section)\s*#?\s*\d+[a-z]?\b/i); const crs = all.match(/\b(Stat|Statistics|Math|CS|Physics|Econ|AM|APMTH|ES|Chem|MCB|EC)\s*\d{2,3}[a-z]?\b/); if (hw) guess = (crs ? crs[0] + ' ' : '') + hw[0]; }
  // solution scaffolding
  if (opts.solutions) { const out = []; for (let k = 0; k < specs.length; k++) { out.push(specs[k]); if (specs[k].type === 'box' && specs[k].kind === 'prob' && !(specs[k]._grp && specs[k + 1] && specs[k + 1]._grp === specs[k]._grp)) { let j = k + 1; while (j < specs.length && specs[j].type === 'box' && specs[j].kind === 'rmk') j++; const nx = specs[j]; if (!(nx && nx.type === 'box' && (nx.kind === 'sol' || nx.kind === 'proof'))) out.push({ id: uid('b'), type: 'box', kind: 'sol', text: '' }); } } specs.length = 0; specs.push(...out); }
  specs.forEach(x => delete x._grp);
  // \ref{…} → live references
  const fix = t => t && t.replace(/\b(?:Theorem|Thm\.?|Lemma|Lem\.?|Proposition|Prop\.?|Corollary|Cor\.?|Definition|Def\.?|Problem|Prob\.?|Exercise|Example|Claim|Figure|Fig\.?|Equation|Eq\.?|Section|Sec\.?|§)\s*(?=\u0002)/g, '').replace(/\u0002([^\u0003]*)\u0003/g, (x, l) => lab[l] ? '@[' + lab[l] + ']' : '??');
  for (const s of specs) { if (s.text) s.text = fix(s.text); if (s.title) s.title = fix(s.title); if (s.rows) s.rows = s.rows.map(r => r.map(fix)); }
  // problems and solutions are exported in the notebook's own format; everything else keeps its original LaTeX
  for (const sp of specs) if (sp.type === 'box' && (sp.kind === 'prob' || sp.kind === 'sol')) { delete sp.tex; delete sp.texPart; }
  return { pre: src.includes('\\begin{document}') ? src.slice(0, src.indexOf('\\begin{document}')).trim() : '', post, title: title ? tidy(texInline(title)).replace(/\n/g, ' ') : guess, author: author ? tidy(texInline(author)) : '', blocks: specs };
}
function importTex(afterId) {
  const into = afterId !== undefined && state.docId && !isInkDoc();
  const m = modal('<div class="texim"><b>⤒ Import LaTeX</b><p class="hint" style="margin:4px 0 10px">Choose a <code>.tex</code> file or paste LaTeX. Theorems, lemmas, problems, solutions and proofs become boxes; equations become numbered equations; <code>\\ref</code>s become live links; your <code>\\newcommand</code>s are expanded.</p>' +
    '<div class="row" style="gap:8px;margin-bottom:8px"><button class="btn" data-t="file">Choose .tex file…</button><span class="hint tfn"></span></div>' +
    '<textarea data-t="src" rows="9" placeholder="…or paste LaTeX here (a whole document or just a few problems)" spellcheck="false"></textarea>' +
    '<label class="hint pxc" style="display:block;margin-top:8px"><input type="checkbox" data-t="sol" checked> add an empty <b>Solution</b> box after each problem</label>' +
    (into ? '<label class="hint pxc" style="display:block;margin-top:4px"><input type="radio" name="texwhere" value="new" checked> as a new note &nbsp; <input type="radio" name="texwhere" value="here"> into this note, below the current block</label>' : '') +
    '<div class="tprev hint" style="min-height:18px;margin-top:8px"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-t="go" disabled>Import</button></div></div>');
  const ta = m.querySelector('[data-t="src"]'); const go = m.querySelector('[data-t="go"]'); const pv = m.querySelector('.tprev'); let fname = '';
  const preview = () => { const t = ta.value; if (!t.trim()) { go.disabled = true; pv.textContent = ''; return; } try { const r = texToBlocks(t, {}); const c = {}; r.blocks.forEach(b => { const k = b.type === 'box' ? (KINDS[b.kind] || {}).label : b.type === 'math' ? 'equation' : /^h/.test(b.type) ? 'heading' : 'paragraph'; c[k] = (c[k] || 0) + 1; }); pv.textContent = r.blocks.length ? 'Found ' + Object.entries(c).map(([k, v]) => v + ' ' + k.toLowerCase() + (v > 1 ? (k.endsWith('s') ? 'es' : 's') : '')).join(', ') + (r.title ? ' — “' + r.title + '”' : '') : 'Nothing to import found.'; go.disabled = !r.blocks.length; } catch (e) { pv.textContent = 'Couldn’t read that LaTeX: ' + e.message; go.disabled = true; } };
  let pt; ta.addEventListener('input', () => { clearTimeout(pt); pt = setTimeout(preview, 250); });
  m.querySelector('[data-t="file"]').addEventListener('click', () => { const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.tex,.ltx,.txt,text/x-tex,text/plain'; inp.onchange = async () => { const f = inp.files[0]; if (!f) return; fname = f.name.replace(/\.(tex|ltx|txt)$/i, ''); m.querySelector('.tfn').textContent = f.name; ta.value = await f.text(); preview(); }; inp.click(); });
  go.addEventListener('click', () => {
    const r = texToBlocks(ta.value, { solutions: m.querySelector('[data-t="sol"]').checked }); if (!r.blocks.length) return;
    const here = into && (m.querySelector('input[name="texwhere"]:checked') || {}).value === 'here'; m.remove();
    if (here) { r.blocks.forEach(b => { delete b.tex; delete b.texPre; delete b.texPart; }); insertBlocksAfter(afterId || state.order[state.order.length - 1], r.blocks, 'import LaTeX'); toast('Imported ' + r.blocks.length + ' blocks', 'Undo', undo); return; }
    const tg = newTarget(); const nm = { id: uid('d'), title: r.title || fname || 'Imported LaTeX', course: tg.course, created: now(), updated: now(), imported: fname || 'pasted' }; if (tg.section) nm.section = tg.section; if (r.pre) nm.tex = { pre: r.pre, post: r.post || '' };
    state.docs.set(nm.id, nm); Store.saveDoc(nm);
    let pos = 1024; const saved = []; for (const x of r.blocks) { const tp = x.type === 'box' ? 'box:' + x.kind : x.type; const nb = newBlock(tp, Object.assign({}, x)); if (nb.tex != null || nb.texPart) nb.texSig = texSigOf(nb); nb.pos = pos; pos += 1024; Store.saveBlock(nm.id, nb, 0); saved.push(nb); }
    if (Store.mode !== 'db' && Store.local.docs[nm.id]) { Store.local.docs[nm.id].blocks = Object.fromEntries(saved.map(b => [b.id, clone(b)])); Store.persist(); }
    renderSide(); openDoc(nm.id); toast('Imported “' + nm.title + '” — ' + saved.length + ' blocks');
  });
  setTimeout(() => ta.focus(), 30);
}
// several selected blocks → one Problem / Solution / Proof / … box (e.g. after pasting a problem statement)
function combineBlocks(ids, kind) {
  const list = state.order.filter(x => ids.includes(x)).map(id => state.blocks.get(id)).filter(Boolean); if (!list.length) return;
  const parts = list.map(b => b.type === 'math' ? '$ ' + (String(b.text || '').includes('\n') ? '\\begin{aligned}' + String(b.text).split('\n').map(r => r.includes('&') ? r : '&' + r).join(' \\\\ ') + '\\end{aligned}' : b.text) + ' $' : /^h\d$/.test(b.type) ? '*' + (b.text || '') + '*' : b.type === 'box' ? (b.title && list.length > 1 ? '_' + b.title + '._ ' : '') + (b.text || '') : b.type === 'table' ? rowsOf(b).map(r => r.join(' | ')).join('\n') : (b.text || '')).filter(x => String(x).trim());
  const first = list[0]; const rest = list.slice(1).map(b => b.id);
  const title = list.length === 1 && first.type === 'box' ? first.title : (/^h\d$/.test(first.type) && list.length > 1 ? '' : '');
  change('combine into ' + KINDS[kind].label.toLowerCase(), list.map(b => b.id), () => {
    first.type = 'box'; first.kind = kind; first.text = parts.join('\n\n'); if (title) first.title = title; else if (/^h\d$/.test(list[0].type)) delete first.title; first.updated = now(); Store.saveBlock(state.docId, first, 0);
    for (const id of rest) { const b = state.blocks.get(id); if (b && b.comments && b.comments.length) { first.comments = (first.comments || []).concat(b.comments); } state.blocks.delete(id); Store.deleteBlock(state.docId, id); }
    const el = $('b-' + first.id); if (el) el.querySelector('.slot').innerHTML = '';
  });
  sortOrder(); clearSel(); renderAll(); setSel([first.id]); toast('Combined into one ' + KINDS[kind].label, 'Undo', undo);
}
Object.assign(window.__nb || (window.__nb = {}), { texToBlocks, combineBlocks, importTex, docLatex: (o) => docLatex(o) });

// ---------------------------------------------------------------- asides (things added while reviewing)
function toggleAsideMode() { state.asideMode = !state.asideMode; $('paper').classList.toggle('asidemode', state.asideMode); toast(state.asideMode ? 'New blocks are asides until you turn this off' : 'New blocks are part of the notes again', state.asideMode ? 'Turn off' : '', toggleAsideMode); }
function mergeAside(ids) { change('merge into notes', ids, () => { for (const id of ids) { const b = state.blocks.get(id); if (b) { delete b.aside; Store.saveBlock(state.docId, b, 0); } } }); renderAll(); toast('Merged into the main notes', 'Undo', undo); }
function makeAside(ids) { change('make aside', ids, () => { for (const id of ids) { const b = state.blocks.get(id); if (b) { b.aside = { t: now() }; Store.saveBlock(state.docId, b, 0); } } }); renderAll(); }

// ---------------------------------------------------------------- Claude helpers
async function getSample() { try { const s = window.claude && window.claude.use ? await window.claude.use('sample') : null; return s && !window.__web ? withChosenModel(s) : s; } catch (e) { return null; } }
// ---- the Claude model + effort for every request (✦ Claude menu → Claude model…); '' = automatic. A call that names its own
// model (the conversion dialogs' picker) keeps it.
const ALL_MODELS = [['', 'Automatic', 'claude.ai picks for each task'], ['claude-opus-5-5', 'Opus 5.5', 'most capable'], ['claude-sonnet-5-5', 'Sonnet 5.5', 'fast and capable'], ['claude-opus-5', 'Opus 5', ''], ['claude-haiku-5-5', 'Haiku 5.5', 'fastest']];
const ALL_EFFORTS = [['', 'Automatic', 'matched to the task'], ['low', 'Low', 'fastest'], ['medium', 'Medium', ''], ['high', 'High', 'most careful'], ['xhigh', 'Extra high', ''], ['max', 'Max', 'slowest']];
function chosenOpts(o) {
  o = Object.assign({}, o); const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || '';
  if (m && !o.model) { o.model = m; if (!o.modelTier) o.modelTier = 'default'; }
  if (e && !o.effort) o.effort = e;
  return o;
}
window.__nbChosenOpts = chosenOpts;
function withChosenModel(s) {
  const w = function (input, o) { return s(C.explicitTex(input), chosenOpts(o)); };
  if (typeof s.json === 'function') w.json = (input, o) => s.json(C.explicitTex(input), chosenOpts(o));
  if (typeof s.limits === 'function') w.limits = (...a) => s.limits(...a);
  return w;
}
function chosenModelLabel() { const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || ''; const ml = (ALL_MODELS.find(x => x[0] === m) || ALL_MODELS[0])[1], el = (ALL_EFFORTS.find(x => x[0] === e) || ALL_EFFORTS[0])[1]; return m || e ? ml + ' · ' + el + ' effort' : 'Automatic'; }
function openModelChoice() {
  const m = lsGet('nb.aiModelAll') || '', e = lsGet('nb.aiEffortAll') || '';
  const opts = (list, cur) => list.map(([v, l, h]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + l + (h ? ' — ' + h : '') + '</option>').join('');
  const d = modal('<div style="width:min(420px,calc(100vw - 48px));font:13px var(--f-ui)"><b>✦ Claude model</b><p class="hint" style="margin:4px 0 10px">Used for Ask, explanations, comment replies, interactives and the other ✦ tools. Converting handwriting or a PDF into notes has its own choice in that dialog.</p>' +
    '<label style="display:block;margin:6px 0">Model<select data-mc="model" style="display:block;width:100%;margin-top:3px">' + opts(ALL_MODELS, m) + '</select></label>' +
    '<label style="display:block;margin:6px 0">Effort <span class="hint">— how hard Claude thinks before answering</span><select data-mc="effort" style="display:block;width:100%;margin-top:3px">' + opts(ALL_EFFORTS, e) + '</select></label>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-mc="cancel">Cancel</button><button class="btn go" data-mc="save">Save</button></div></div>');
  d.addEventListener('click', ev => { const b = ev.target.closest('[data-mc]'); if (!b || b.tagName === 'SELECT') return;
    if (b.dataset.mc === 'save') { lsSet('nb.aiModelAll', d.querySelector('[data-mc="model"]').value); lsSet('nb.aiEffortAll', d.querySelector('[data-mc="effort"]').value); toast('Claude: ' + chosenModelLabel()); }
    if (b.dataset.mc === 'save' || b.dataset.mc === 'cancel') d.remove(); });
}
// ---- which Claude model does the heavy jobs (converting handwriting / PDFs into notes). user, Nov 12: "default to Opus 5.5 high"
const AI_MODELS = (window.__web && window.__web.aiModels && window.__web.aiModels()) || [['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-opus-5', 'Opus 5'], ['', 'Automatic (best available)']];
const AI_EFFORTS = [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']];
function aiModelPref() { return { model: lsGet('nb.aiModel') ?? 'claude-opus-5-5', effort: lsGet('nb.aiEffort') || 'high' }; }
// options for a sample() call that should use the chosen model; falls back to the most capable tier if the model can't answer
function aiModelOpts(pref, extra) { pref = pref || aiModelPref(); const o = { modelTier: 'complex', effort: pref.effort || 'high' }; if (pref.model) o.model = pref.model; return Object.assign(o, extra || {}); }
// two <select>s (model + effort) for a dialog; read them back with aiModelRead(root)
function aiModelPicker() { const p = aiModelPref(); return '<span class="aimodel" style="display:inline-flex;gap:6px;align-items:center;font:12.5px var(--f-ui)"><label>Model <select data-aim="model">' + AI_MODELS.map(([v, l]) => '<option value="' + v + '"' + (v === p.model ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label><label>Effort <select data-aim="effort">' + AI_EFFORTS.map(([v, l]) => '<option value="' + v + '"' + (v === p.effort ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></label></span>'; }
function aiModelRead(root) { const m = root && root.querySelector('[data-aim="model"]'), e = root && root.querySelector('[data-aim="effort"]'); const pref = { model: m ? m.value : aiModelPref().model, effort: e ? e.value : aiModelPref().effort }; lsSet('nb.aiModel', pref.model); lsSet('nb.aiEffort', pref.effort); return pref; }
function sampleErr(e) { if (e && e.webMsg) return e.webMsg; return e && e.code === 'not_granted' ? 'Claude wasn’t allowed to answer in this view.' : e && e.code === 'rate_limited' ? 'Too many requests — try again in a moment.' : 'Couldn’t reach Claude.'; }
function blockPlain(b) {
  if (!b) return '';
  const n = state.nums[b.id] || {};
  if (b.type === 'table') return rowsOf(b).map(r => '| ' + r.join(' | ') + ' |').join('\n');
  if (b.type === 'box') { const K = KINDS[b.kind] || {}; const lab = (K.num || K.own) && n.label ? n.label : (K.label || n.label || ''); /* unnumbered labels already end in "(title)" — don't repeat it */ return lab + (b.title ? ' (' + b.title + ')' : '') + ': ' + (b.text || ''); }
  if (b.type === 'math') return 'Equation ' + (n.label || '') + ': ' + mathBlockTex(b.text);
  if (b.type === 'ink' && !(b.ink && b.ink.img)) return '[drawing' + (b.ink && b.ink.cap ? ': ' + b.ink.cap : '') + ((b.ink && b.ink.shapes || []).filter(x => x.txt).length ? ' — labels: ' + b.ink.shapes.filter(x => x.txt).map(x => x.txt).join('; ') : '') + ']';
  if (b.ink && b.ink.img) return '[printed page' + (b.ink.src ? ' ' + b.ink.src : '') + ']' + (b.ink.text ? ':\n' + b.ink.text.slice(0, 1500) : '');
  if (b.type === 'page') return '[handwritten page]';
  if (b.type === 'image') return '[image' + (b.img && b.img.cap ? ': ' + b.img.cap : '') + ']';
  return b.text || '';
}
// context centred on a block (Nov 12 testing: docContext only sent the TOP of long notes, so Claude missed the part being asked about).
// Outline of every heading/result, then the blocks nearest `focusId`, growing outward until the budget is used. Skips Claude summaries/outlines.
function docContextNear(focusId, maxChars) {
  maxChars = maxChars || 12000; const m = state.docs.get(state.docId) || {};
  const all = ordered().filter(b => !(b.type === 'box' && (b.kind === 'sum' || b.kind === 'outline')));
  const txt = b => { const t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); return t.trim() ? (b.aside ? '[aside] ' : '') + t : ''; };
  const full = all.map(txt); const total = full.reduce((a, t) => a + t.length + 1, 0);
  let head = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n';
  if (total <= maxChars) return head + full.filter(Boolean).join('\n') + '\n';
  const outline = all.map((b, i) => (/^h[123]$/.test(b.type) || (b.type === 'box' && (state.nums[b.id] || {}).label)) ? '- ' + full[i].split('\n')[0].slice(0, 120) : '').filter(Boolean).join('\n');
  head += 'Outline of the whole notes:\n' + outline.slice(0, Math.floor(maxChars / 4)) + '\n\nThe part of the notes around the question:\n';
  let k = Math.max(0, all.findIndex(b => b.id === focusId)); let lo = k, hi = k, used = head.length + full[k].length;
  while (true) { let grew = false; if (lo > 0 && used + full[lo - 1].length < maxChars) { lo--; used += full[lo].length + 1; grew = true; } if (hi < all.length - 1 && used + full[hi + 1].length < maxChars) { hi++; used += full[hi].length + 1; grew = true; } if (!grew) break; }
  return head + (lo > 0 ? '…\n' : '') + full.slice(lo, hi + 1).filter(Boolean).join('\n') + (hi < all.length - 1 ? '\n…' : '') + '\n';
}
function docContext(maxChars) {
  const m = state.docs.get(state.docId) || {}; let s = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n';
  for (const b of ordered()) { const t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (t.trim()) s += (b.aside ? '[aside] ' : '') + t + '\n'; if (s.length > (maxChars || 12000)) { s += '…(truncated)\n'; break; } }
  return s;
}
function blockContext(b) {
  const lines = []; const i = state.order.indexOf(b.id);
  for (let k = i - 1; k >= 0; k--) { const p = state.blocks.get(state.order[k]); if (/^h[12]$/.test(p.type)) { lines.push('Section: ' + plain(p.text)); break; } }
  for (const r of refsIn(b).map(x => state.blocks.get(x)).filter(Boolean)) lines.push('Referenced ' + ((state.nums[r.id] || {}).label || '') + ': ' + blockLatex(r, {}).slice(0, 900));
  return lines.join('\n');
}
// context sent to Claude: no LaTeX anchors, margin marks or highlight markup (noise that also confuses the notation)
function ctxClean(t) { return String(t || '').replace(/\\phantomsection/g, '').replace(/\\label\{[^{}]*\}/g, '').replace(/\\marginpar\{(?:[^{}]|\{[^{}]*\})*\}/g, '').replace(/\\hlc(?:\[[a-z]+\])?\{/g, '{').replace(/(^|[\s(\[{"'“*_,;:])==(?:\{[a-z]+\})?(?=[^\s=])((?:(?!==)[\s\S]){0,3000}?[^\s=])==(?!=)/g, '$1$2').replace(/(^|[\s(\[{"'“*_,;:])==(?:\{[a-z]+\})?(?=[^\s=])/g, '$1').replace(/([^\s=!<>])==(?=[\s.,;:)\]]|$)/gm, '$1'); }
// a chat answer → note blocks: displayed equations become math blocks, the rest text (lists stay "- " lines)
function chatBlocks(text, extra) {
  const out = []; let cur = []; const flush = () => { const t = cur.join('\n').replace(/^\s+|\s+$/g, ''); if (t) out.push(Object.assign({ type: 'p', text: autoLink(t) }, extra || {})); cur = []; };
  for (const line of String(typeof normClaude === 'function' ? normClaude(text || '') : text || '').split('\n')) { const m = line.trim().match(/^(?:\$\$([\s\S]+)\$\$|\\\[([\s\S]+)\\\]|\$ ([^$]+) \$)$/);
    if (m) { flush(); out.push(Object.assign({ type: 'math', text: (m[1] || m[2] || m[3]).trim() }, extra || {})); } else cur.push(line); }
  flush(); return out;
}
// the block as Claude should read it: its own text only — no comment threads, margin marks or LaTeX anchors (Nov 12 testing: every thread was sent along)
function aiSrc(b) { return b ? blockLatex(b, { comments: false, marks: false }).replace(/\\phantomsection/g, '').replace(/\\label\{[^}]*\}/g, '').replace(/\\marginpar\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '').trim() : ''; }
// a proof box, or a paragraph that starts "*Proof.*" / "*Why …*"
function isProofBlock(b) { return !!b && ((b.type === 'box' && (b.kind === 'proof' || b.kind === 'sol')) || (b.type === 'p' && /^\s*[*_]+\s*(Proof|Why)\b/i.test(b.text || ''))); }
function printoutContext(b) {
  const ink = b.ink || {}; const out = [];
  if (ink.text) out.push('Text of this page (extracted from the PDF):\n"""\n' + ink.text.slice(0, 4000) + '\n"""');
  if (ink.src) {
    const base = ink.src.replace(/, p\. \d+$/, ''); const pages = ordered().filter(x => x.ink && x.ink.src && x.ink.src.replace(/, p\. \d+$/, '') === base);
    const i = pages.indexOf(b); const title = x => (x.ink.text || '').split('\n').map(t => t.trim()).find(t => t.length > 2) || '';
    const near = []; for (const j of [i - 2, i - 1, i + 1, i + 2]) { const x = pages[j]; if (x && title(x)) near.push((j < i ? 'earlier' : 'later') + ' page ' + x.ink.src.replace(/^.*, p\. /, 'p. ') + ': ' + title(x).slice(0, 120)); }
    if (near.length) out.push('Neighbouring pages of "' + base + '" (first line of each): ' + near.join(' | '));
  }
  return out.join('\n');
}
// every written answer comes from js/ask.js: one style, one way to gather the context, one way to show it
const Ask = window.NBAsk({ eqToText, showMath, markMath, state, Store, esc, uid, now, toast, plain, textHtml, claudeHtml, inlineHtml, normClaude, openMathCut, repErr, repList, repOf, fmtShort, fmtDate, fromColor, fromName, getSample, docContextNear, blockContext, blockPlain, aiSrc, ctxClean, printoutContext, regionImages, blobOfBlock, isProofBlock,
  pending: pendingReps, drafts: cmtDrafts, cmtCardM, keepFocus, refreshCmtCards, layoutCmts, paintCmtHl, fitCmtUI, selectCmt, remarkSpan, setCmtsHidden, ordered, selIds, selBlocks, insertAfter, undo, jumpTo, closePops, keyName: k => (isMac ? '⌘' : 'Ctrl+') + k, hideBubbles: () => { SelBub.hide(); HlBub.hide(); },
  get Panel() { return Panel; }, get Books() { return Books; } });
const FMT = Ask.FMT;
// a question, doubt or possible error marked in the notes: asked about in a thread beside it
function askMark(b, mi) {
  const inline = mi.dataset.inline === '1', kind = inline ? 'ask' : mi.dataset.mk, note = (markState(b, mi).note || '').trim(); $('side').classList.remove('open'); jumpTo(b.id);
  Ask.ask({ bid: b.id, quote: mi.dataset.q || '' }, note, kind === 'ask' ? 'answer' : 'verify');
}
function convertToText(id) { return photoAI(id, 'transcribe'); }

// ---------------------------------------------------------------- clean up (keeps a raw copy), summarize, versions
const TEXTY = new Set(['p', 'h1', 'h2', 'h3', 'math', 'box', 'table']);
async function cleanUp(ids) {
  if (state.editing) stopEdit();
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const blocks = ids.map(id => state.blocks.get(id)).filter(b => b && TEXTY.has(b.type));
  if (!blocks.length) { toast('Nothing to clean up here — select text blocks'); return; }
  const payload = blocks.map(b => ({ id: b.id, type: b.type, kind: b.kind, title: b.title, text: b.text, rows: b.type === 'table' ? rowsOf(b) : undefined, aside: b.aside ? true : undefined }));
  const json = JSON.stringify(payload);
  if (json.length > 30000) { toast('That’s a lot at once — select one section (a heading and what follows) and try again'); return; }
  const m = modal('<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><b>✦ Clean up</b><span class="hint">Claude is tidying ' + blocks.length + ' block' + (blocks.length > 1 ? 's' : '') + '…</span></div><div class="cmp"><div><h4>Before</h4>' + blocks.map(b => '<div class="cb view">' + viewHtml(b) + '</div>').join('') + '</div><div><h4>After</h4><div class="after ph">Working…</div></div></div><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><span class="hint" style="margin-right:auto">Accepting saves your raw version first (Claude ▸ Version history), and ⌘Z undoes it.</span><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="ok" disabled>Use cleaned version</button></div>');
  const docM = state.docs.get(state.docId) || {};
  const prompt = 'You clean up a student\'s rough lecture notes for ' + (docM.course || 'a math/statistics course') + ' ("' + (docM.title || '') + '"). The notes are blocks in a forgiving syntax: plain text with math either written in words ("sum from i=1 to n of x_i", "x geq 0") or inside $...$ (LaTeX), lists as "- " lines, *bold*, _italic_, ==highlight==, ??question?? markers, and references like @[id] to other blocks. Shorthand like "b/c" (because), "w/" (with), "w/o" (without) and "b/w" (between) is English, not math: keep it as text, never as a fraction.\n\n' +
    'Clean them up: fix typos and garbled math (put math in $...$ with correct LaTeX), keep ordinary paragraphs together in one p block (blank line between paragraphs; start a new block only for headings, boxes, numbered equations, tables), turn obvious definitions/theorems/proofs/examples into boxes (type "box" with kind def|thm|prop|lem|cor|proof|ex|rmk|intu|motiv|warn|fix|sum and a short title), use type "math" for standalone displayed equations (text = the equation only, LaTeX ok), keep headings (h1/h2/h3) and tables (type "table" with rows). Keep ALL content and the student\'s own wording and meaning — do not add new facts, do not drop anything. Keep every @[id] reference and every ??question?? marker exactly. When an output block corresponds to an input block, reuse its "id"; new blocks have no id. Keep "aside": true on blocks that had it. A block that is already clean must come back unchanged (same id, same text) — never shorten, summarize or merge away content.\n\n' +
    'Input blocks (JSON):\n' + json + '\n\nReply with only a JSON object: {"blocks": [{"id"?, "type", "kind"?, "title"?, "text"?, "rows"?, "aside"?}, ...]}';
  let out = null;
  try {
    const r = await sample(prompt, { modelTier: 'default' });
    const t = r.text.replace(/^```(?:json)?\s*|\s*```$/g, ''); out = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)).blocks;
    if (!Array.isArray(out) || !out.length) throw new Error('empty');
  } catch (e) { m.querySelector('.after').textContent = e && e.code ? sampleErr(e) : 'Claude’s answer didn’t come back in a usable form — try again, or select fewer blocks.'; return; }
  const valid = new Set(blocks.map(b => b.id));
  out = out.filter(x => x && x.type).map(x => { const t = ['p', 'h1', 'h2', 'h3', 'math', 'box', 'table'].includes(x.type) ? x.type : 'p'; const o = { type: t, text: x.text || '' }; if (t === 'box') { o.kind = KINDS[x.kind] ? x.kind : 'rmk'; if (x.title) o.title = x.title; } if (t === 'table') o.rows = Array.isArray(x.rows) ? x.rows.map(r => r.map(String)) : [['']]; if (x.id && valid.has(x.id)) o.id = x.id; if (x.aside) o.aside = { t: now() }; return o; });
  computeNums();
  m.querySelector('.after').classList.remove('ph');
  m.querySelector('.after').innerHTML = out.map(x => '<div class="cb view">' + viewHtml(Object.assign({ id: x.id || 'tmp' }, x)) + '</div>').join('');
  const ok = m.querySelector('[data-x="ok"]'); ok.disabled = false;
  // a short answer would silently drop their notes: check before offering it (Nov 12 testing)
  const lenOf = xs => xs.reduce((a, x) => a + plain(x.type === 'table' ? (x.rows || rowsOf(x)).map(r => r.join(' ')).join(' ') : x.text || '').replace(/\s+/g, '').length, 0);
  const inLen = lenOf(blocks), outLen = lenOf(out); const keptIds = new Set(out.filter(x => x.id).map(x => x.id));
  const lostCmts = blocks.filter(b => !keptIds.has(b.id) && (b.comments || []).length);
  const warn = [];
  if (inLen > 40 && outLen < 0.7 * inLen) warn.push('Claude’s version is ' + Math.round(100 - outLen / inLen * 100) + '% shorter than yours — some of your notes may be missing. Compare before using it.');
  if (lostCmts.length) warn.push(lostCmts.length + ' block' + (lostCmts.length > 1 ? 's' : '') + ' with comments would be replaced; their comments will move to the first cleaned block.');
  if (warn.length) { const w = document.createElement('div'); w.className = 'cuwarn'; w.style.cssText = 'margin-top:8px;padding:7px 10px;border:1px solid var(--k-warn);border-radius:8px;color:var(--k-warn);font:13px var(--f-ui)'; w.textContent = '⚠ ' + warn.join(' '); m.querySelector('.cmp').after(w); ok.textContent = 'Use it anyway'; ok.classList.remove('go'); }
  ok.onclick = async () => {
    ok.disabled = true; ok.textContent = 'Saving raw copy…';
    try { await Store.saveVersion(state.docId, 'Raw copy before clean-up', ordered()); } catch (e) { toast('Couldn’t save the raw copy, so nothing was changed'); ok.disabled = false; ok.textContent = 'Use cleaned version'; return; }
    const lo = Math.min(...blocks.map(b => b.pos)), hi = Math.max(...blocks.map(b => b.pos));
    const nextPos = (() => { const i = state.order.indexOf(blocks[blocks.length - 1].id); const nx = state.order.slice(i + 1).map(id => state.blocks.get(id)).find(b => !valid.has(b.id)); return nx ? nx.pos : hi + 1024; })();
    const before = snap(blocks.map(b => b.id)); const touched = [];
    const usedIds = new Set(out.filter(x => x.id).map(x => x.id));
    const carry = []; for (const b of blocks) if (!usedIds.has(b.id)) { carry.push(...(b.comments || [])); state.blocks.delete(b.id); Store.deleteBlock(state.docId, b.id); }
    out.forEach((x, k) => {
      const pos = lo + (Math.min(nextPos, hi + 1024) - lo) * (k / out.length);
      const old = x.id ? state.blocks.get(x.id) : null;
      const nb = old ? Object.assign(old, { type: x.type, kind: x.kind, title: x.title, text: x.text, rows: x.rows, pos, updated: now() }) : newBlock(x.type === 'box' ? 'box:' + x.kind : x.type, Object.assign({}, x, { pos }));
      if (!x.title) delete nb.title; if (x.type !== 'table') delete nb.rows; if (x.type !== 'box') delete nb.kind;
      if (x.aside) nb.aside = x.aside;
      state.blocks.set(nb.id, nb); Store.saveBlock(state.docId, nb, 0); touched.push(nb.id); if (!(nb.id in before)) before[nb.id] = null;
    });
    if (carry.length && touched.length) { const fb = state.blocks.get(touched[0]); fb.comments = (fb.comments || []).concat(carry); Store.saveBlock(state.docId, fb, 0); } // never drop their comment threads
    record('clean up', before, Object.keys(before));
    sortOrder(); renderAll(); m.remove(); clearSel();
    toast('Cleaned up — your raw version is in Version history', 'Undo', undo);
  };
}
async function summarizeDoc() {
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  toast('Claude is summarizing…');
  // the WHOLE lecture (Nov 12 testing: only the top was sent), without Claude's own summary/outline or review asides
  const docM = state.docs.get(state.docId) || {};
  const src = ordered().filter(b => !b.aside && !(b.type === 'box' && (b.kind === 'sum' || b.kind === 'outline')) && !(b.type === 'ink' && b.ink && /^Outline map/.test(b.ink.cap || '')));
  const line = (b, cap) => { let t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (cap && t.length > cap) t = t.slice(0, cap) + '…'; return t.trim(); };
  let notes = src.map(b => line(b)).filter(Boolean).join('\n');
  if (notes.length > 40000) notes = src.map(b => line(b, /^h[123]$/.test(b.type) || (b.type === 'box' && RECALL.has(b.kind)) ? 1500 : 400)).filter(Boolean).join('\n').slice(0, 40000); // very long: results in full, the rest shortened
  const old = ordered().find(b => b.type === 'box' && b.kind === 'sum' && /^Lecture summary$/i.test(b.title || ''));
  try {
    const r = await sample('Summarize this lecture for review: list the key definitions and results (by their labels like "Theorem 3" when present), the main idea of each proof in one line, and the 2–3 things most worth remembering. Use the notes\' notation; never add results that are not in the notes. At most 8 bullets and 160 words, "- " bullets, each one a statement they can read on its own.\n\nCourse: ' + (docM.course || 'unknown') + '\nNotes title: ' + (docM.title || 'untitled') + '\n\n' + notes + '\n\n' + FMT, { modelTier: 'default' });
    const text = autoLink(r.text.trim());
    const cur = old && state.blocks.get(old.id);
    if (cur) { change('summary', [cur.id], () => { cur.text = text; cur.updated = now(); Store.saveBlock(state.docId, cur, 0); }); renderAll(); jumpTo(cur.id); toast('Summary updated', 'Undo', undo); return; } // summarize again: replace the old one (undoable)
    const first = state.order[0]; const b = newBlock('box:sum', { title: 'Lecture summary', text });
    b.pos = first ? state.blocks.get(first).pos - 512 : 1024; state.blocks.set(b.id, b); sortOrder(); Store.saveBlock(state.docId, b, 0); record('summary', { [b.id]: null }, [b.id]); renderAll(); jumpTo(b.id);
  } catch (e) { toast(sampleErr(e)); }
}
// ✦ Write a section…: new blocks from the student's request, grounded in the reading pages they have open
async function writeSection() {
  if (!state.docId) { toast('Open a note first'); return; }
  const sel = state.editing || selIds().pop();
  if (state.editing) stopEdit();
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const last = state.order[state.order.length - 1];
  const R = Panel.reader && Panel.reader.pdf ? Panel.reader : null; const np = R ? R.pdf.numPages : 0;
  const m = modal('<div class="pa ws"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><b>✦ Write a section</b></div>' +
    '<p class="hint" style="margin:0 0 10px">Claude writes new blocks (definitions, theorems, a worked example, an exercise with its solution…) in the style of your notes. You’ll see a preview before anything is added.</p>' +
    '<label class="wsl">What should it cover?<textarea data-x="ask" rows="3" placeholder="e.g. Cholesky and spectral decompositions, using the matrix appendix"></textarea></label>' +
    (R ? '<label class="wsl row"><input type="checkbox" data-x="useR" checked> Base it on <b>' + esc(R.title) + '</b>, pages <input data-x="p0" type="number" min="1" max="' + np + '" value="' + R.page + '"> to <input data-x="p1" type="number" min="1" max="' + np + '" value="' + Math.min(np, R.page + 3) + '"></label>'
       : '<p class="hint wsl">Tip: to base it on the book, open it under Reading first and go to the pages you want (e.g. the appendix) — they’ll be offered here.</p>') +
    '<div class="wsl row">Put it <select data-x="where">' + (sel ? '<option value="after">after the selected block</option>' : '') + '<option value="end">at the end</option></select><label><input type="checkbox" data-x="aside"> as an aside</label></div>' +
    '<div class="after ph" hidden></div>' +
    '<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn" data-x="go">Write it</button><button class="btn go" data-x="ok" hidden>Add to notes</button></div></div>', 'wsm');
  const q = k => m.querySelector('[data-x="' + k + '"]'); const af = m.querySelector('.after'); let out = [];
  setTimeout(() => q('ask').focus(), 30);
  q('ask').addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); q('go').click(); } });
  q('go').onclick = async () => {
    const ask = q('ask').value.trim(); if (!ask) { q('ask').focus(); return; }
    const go = q('go'); go.disabled = true; go.textContent = 'Writing…'; af.hidden = false; af.classList.add('ph'); af.textContent = 'Claude is reading' + (R && q('useR') && q('useR').checked ? ' the pages' : ' your notes') + ' and writing the section…';
    let reading = '', p0 = 0, p1 = 0;
    try {
      if (R && q('useR') && q('useR').checked) {
        p0 = Math.max(1, Math.min(np, +q('p0').value || R.page)); p1 = Math.max(p0, Math.min(np, +q('p1').value || p0, p0 + 14));
        for (let i = p0; i <= p1; i++) { const t = await Panel.pageText(i - 1); reading += '\n[page ' + i + ']\n' + (t.raw || ''); if (reading.length > 30000) break; }
      }
      const dm = state.docs.get(state.docId) || {};
      const bookCtx = !reading && Books.wants(ask) ? await Books.prompt(ask, '') : '';
      const prompt = 'You are writing a new section for a student’s lecture notes (' + (dm.course || 'a math/statistics course') + ', “' + (dm.title || '') + '”).\nThe student asks: "' + ask + '"\n\n' +
        bookCtx + (reading ? 'Base it on these pages of “' + R.title + '” (PDF pages ' + p0 + '–' + p1 + '). Be faithful to the book: keep its notation and statements, cite its section numbers like "(appendix A.10)" when it has them, and don’t invent results it doesn’t contain.\n<<<' + reading.slice(0, 30000) + '\n>>>\n\n' : bookCtx ? '\n\nBe faithful to the reading: keep its notation and statements and cite its section numbers.\n\n' : 'Use standard material at the level of the course.\n\n') +
        'Results already in the notes (cite them by these labels instead of restating them; don’t duplicate any): ' + (ordered().filter(x => x.type === 'box' && RECALL.has(x.kind)).map(x => (state.nums[x.id] || {}).label + (x.title ? ' (' + plain(x.title).slice(0, 50) + ')' : '')).join('; ') || 'none') + '\n\n' +
        'The lecture notes around where it goes (don’t repeat what is already there; you may refer to it in words):\n' + docContextNear(q('where').value === 'after' && sel ? sel : (state.order[state.order.length - 1] || last), 8000) + '\n\n' +
        'Write it the way these notes are written: start with one {"type":"h2"} heading; state definitions and theorems in boxes; give short proofs as "*Proof.* …" paragraphs when they are short; add one small worked example with actual numbers, an intuition box where it helps, and, if natural, one exercise as {"type":"box","kind":"pencil","title":"…","text":"the problem … *Solution.* …"}. A displayed equation inside a text can be its own line written "$ … $". Keep it focused: about 6–14 blocks.\n\n' +
        BLOCK_SCHEMA + ' Box kind "pencil" (an exercise with its solution) is also allowed.\n\nReply with only JSON: {"summary":"one sentence on what you wrote","blocks":[…]}';
      const r = await sample(prompt, { modelTier: 'default' });
      const j = parseJSONReply(r.text); out = normBlocks(j.blocks, {});
      if (!out.length) throw new Error('empty');
      af.classList.remove('ph'); af.innerHTML = '<p class="hint" style="margin:0 0 6px">' + esc(j.summary || '') + '</p>' + protoHtml(out); paintProtos(af, out);
      q('ok').hidden = false; go.textContent = 'Rewrite';
    } catch (e) { af.classList.remove('ph'); af.textContent = e && e.code ? sampleErr(e) : 'Claude’s answer didn’t come back in a usable form — try Write it again.'; go.textContent = 'Write it'; }
    go.disabled = false;
  };
  q('ok').onclick = () => {
    if (!out.length) return; const asAside = q('aside').checked; const t = now();
    const list = out.map(x => Object.assign({}, x, asAside ? { aside: { t, by: 'claude' } } : {}));
    const after = q('where').value === 'after' && sel ? sel : (state.order[state.order.length - 1] || last);
    m.remove(); const made = insertBlocksAfter(after, list, 'write section'); if (made[0]) jumpTo(made[0]);
    toast('Added the section', 'Undo', undo);
  };
}
// a wide, short map: numbered boxes left to right, wrapping to the next row (right to left) so every arrow is short and nothing overlaps
function outlineMap(steps) {
  const n = steps.length, perRow = n <= 4 ? n : Math.ceil(n / 2), rows = Math.ceil(n / perRow);
  const W = 1000, M = 16, GAP = 46, BH = 78, RG = 46; const bw = Math.floor((W - 2 * M - (perRow - 1) * GAP) / perRow);
  const shapes = [];
  steps.forEach((st, i) => {
    const r = Math.floor(i / perRow), c0 = i % perRow, c = r % 2 ? perRow - 1 - c0 : c0;
    let t = String(st.title || st.text || '').split(/(\$[^$]*\$)/).map((x, i) => i % 2 ? x : x.replace(/[*_]/g, '')).join('').trim(); /* keep _ inside $math$ (subscripts) */ if (t.length > 34) t = t.slice(0, 32).replace(/\s+\S*$/, '') + '…';
    shapes.push({ id: 'o' + i, type: 'rect', x: M + c * (bw + GAP), y: M + r * (BH + RG), w: bw, h: BH, text: (i + 1) + '. ' + t, color: '#2F5D8A' });
  });
  for (let i = 0; i + 1 < n; i++) shapes.push({ type: 'arrow', from: 'o' + i, to: 'o' + (i + 1), color: '#2F5D8A' });
  return inkFromDiagram({ height: M * 2 + rows * BH + (rows - 1) * RG, shapes });
}
// ✦ Make outline: a lecture outline (how one idea leads to the next) or a proof outline, as step cards + a box-and-arrow map
async function makeOutline(scopeIds) {
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const all = ordered().filter(b => b.kind !== 'outline' && !(b.type === 'ink' && b.ink && b.ink.cap && /^Outline map/.test(b.ink.cap)));
  const scope = scopeIds && scopeIds.length ? scopeIds.map(id => state.blocks.get(id)).filter(Boolean) : all;
  if (!scope.length) { toast('Nothing to outline yet.'); return; }
  const proof = scope.length <= 3 && scope.some(isProofBlock);
  const lecture = !scopeIds || !scopeIds.length;
  const m = state.docs.get(state.docId) || {};
  let ctx = 'Course: ' + (m.course || 'unknown') + '\nNotes title: ' + (m.title || 'untitled') + '\n\n'; const ids = new Set();
  for (const b of scope) {
    let t = blockPlain(b).replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || 'ref'); if (!t.trim()) continue;
    const lab = (state.nums[b.id] || {}).label || ''; if (t.length > 900) t = t.slice(0, 900) + '…';
    ctx += '[' + b.id + ']' + (lab && /^h|box|math/.test(b.type) ? ' (' + lab + ')' : '') + ' ' + t + '\n'; ids.add(b.id);
    if (ctx.length > 22000) { ctx += '…(truncated)\n'; break; }
  }
  if (proof) { const tgt = (() => { const p = scope.find(b => b.kind === 'proof'); const m2 = p && (p.title || '').match(/@\[([^\]]+)\]/); if (m2) return state.blocks.get(m2[1]); const pp = scope.find(isProofBlock); const k = pp ? state.order.indexOf(pp.id) : -1; const prev = k > 0 && state.blocks.get(state.order[k - 1]); return pp && pp.type === 'p' && prev && prev.type === 'box' && RECALL.has(prev.kind) && !scope.includes(prev) ? prev : null; })(); if (tgt) ctx = '[' + tgt.id + '] (' + ((state.nums[tgt.id] || {}).label || 'statement') + ') ' + blockPlain(tgt) + '\n' + ctx; }
  const task = proof
    ? 'Make a PROOF OUTLINE for the proof below, so the student can see its skeleton before reading the details: what is being proved, the overall strategy, then the key steps in order. Each step says what it establishes and WHY it follows from the previous steps or which earlier result it uses. Name the one key idea or trick.'
    : lecture
      ? 'Make a LECTURE OUTLINE for these notes, so the student never gets lost: the main storyline as 4–8 big ideas in order, and for each one how it leads to (motivates, is needed for, or is generalized by) the next. Group small blocks into ideas; skip logistics.'
      : 'Make an OUTLINE of the selected part of the notes: the 3–8 main ideas in order and how each leads to the next.';
  const prompt = 'You are helping a strong student study. ' + task + '\n\nThe notes are below; each line starts with its block id in brackets.\n\n' + ctx +
    '\n\nReply with only JSON: {"lede":"1–2 short sentences: the big picture and the thread that ties it together","steps":[{"title":"short name of the idea or step (at most 5 words)","text":"one short sentence (under 22 words): what it says or does, and how it follows from the previous step","refs":["block ids where this happens"]}],"keep":"one short question worth keeping in mind while reading, or empty"}. ' +
    'Use 3–8 steps. Only use block ids that appear above. Text fields: plain words, inline math only in $...$ (LaTeX), no displayed equations, no markdown headings.';
  toast(proof ? 'Claude is outlining the proof…' : 'Claude is making the outline…');
  let j; try { const r = await sample(prompt, { modelTier: 'default' }); j = parseJSONReply(r.text); } catch (e) { toast(e && e.code ? sampleErr(e) : 'Claude’s outline didn’t come back in a usable form — try again.'); return; }
  const steps = Array.isArray(j.steps) ? j.steps.filter(x => x && (x.title || x.text)) : [];
  if (!steps.length) { toast('Claude’s outline came back empty — try again.'); return; }
  const refOf = (r) => (Array.isArray(r) ? r : []).filter(id => state.blocks.has(id) && !/^“/.test((state.nums[id] || {}).label || '“')).slice(0, 2); // short labels only (Theorem 2, §3, (4)) — not quoted paragraphs
  const lines = steps.map(x => { const rs = refOf(x.refs); return '1. *' + String(x.title || '').replace(/\*/g, '') + '* — ' + String(x.text || '').trim() + (rs.length ? ' (' + rs.map(id => '@[' + id + ']').join(', ') + ')' : ''); });
  const text = (j.lede ? String(j.lede).trim() + '\n\n' : '') + lines.join('\n') + (j.keep ? '\n\n_Keep asking:_ ' + String(j.keep).trim() : '');
  const pf = proof && scope.find(isProofBlock); const ofm = pf && (pf.title || '').match(/@\[([^\]]+)\]/);
  const list = [{ type: 'box', kind: 'outline', title: proof ? (ofm ? 'proof of @[' + ofm[1] + ']' : 'the proof') : lecture ? 'the big picture' : '', text }];
  list.push({ type: 'ink', ink: outlineMap(steps), cap: 'Outline map — how the ideas connect' });
  // lecture outline goes at the very top; a proof / selection outline right before what it outlines
  const first = lecture ? state.order[0] : scope.map(b => b.id).sort((a, b) => state.order.indexOf(a) - state.order.indexOf(b))[0];
  const i = state.order.indexOf(first); const hi = first ? state.blocks.get(first).pos : 1024; const lo = i > 0 ? state.blocks.get(state.order[i - 1]).pos : hi - 1024 * (list.length + 1);
  const made = []; list.forEach((x, k) => {
    const nb = newBlock(x.type === 'box' ? 'box:' + x.kind : x.type, Object.assign({}, x)); delete nb.cap; delete nb.bbox;
    if (nb.type === 'ink') nb.ink = Object.assign(nb.ink || {}, { cap: x.cap || '' });
    nb.pos = lo + (hi - lo) * (k + 1) / (list.length + 1); state.blocks.set(nb.id, nb); made.push(nb.id);
  });
  sortOrder(); for (const id of made) Store.saveBlock(state.docId, state.blocks.get(id), 0);
  const before = {}; made.forEach(id => before[id] = null); record('outline', before, made); renderAll(); jumpTo(made[0]);
  if (Panel.tab === 'outline') Panel.render();
  toast((proof ? 'Proof outline' : 'Outline') + ' added — click a link to jump to that part; Ctrl+Z undoes it');
}
function modal(html, cls) {
  const m = document.createElement('div'); m.className = 'modal' + (cls ? ' ' + cls : '');
  m.innerHTML = '<div class="mbox" role="dialog" aria-modal="true" tabindex="-1">' + html + '</div>'; document.body.appendChild(m);
  const box = m.firstChild; const lab = box.querySelector('b'); if (lab) { lab.id = lab.id || uid('mt'); box.setAttribute('aria-labelledby', lab.id); }
  const back = document.activeElement;
  // a click on the dark backdrop closes a dialog — but not one that is working or holds a form (it has a Cancel button): that would lose the work
  const cancelBtn = () => [...m.querySelectorAll('[data-x="cancel"]')].find(x => /cancel/i.test(x.textContent)) || null;
  m.addEventListener('click', e => { if ((e.target === m && !cancelBtn()) || e.target.closest('[data-x="cancel"]')) m.remove(); });
  const focusable = () => [...box.querySelectorAll('input:not([type=hidden]):not([disabled]),textarea:not([disabled]),select:not([disabled]),button:not([disabled]),[href],[tabindex]:not([tabindex="-1"])')].filter(x => x.offsetParent !== null || x === document.activeElement);
  const keys = e => {
    if (!m.isConnected) { document.removeEventListener('keydown', keys, true); return; }
    const top = [...document.querySelectorAll('.modal')].pop(); if (top !== m) return; // the dialog in front handles the keys
    if (e.key === 'Escape' && !e.defaultPrevented && !(document.querySelector('.menu,.pop') && !m.contains(document.querySelector('.menu,.pop')))) { e.preventDefault(); e.stopPropagation(); const c = cancelBtn() || m.querySelector('[data-x="cancel"]'); if (c) c.click(); if (m.isConnected) m.remove(); return; }
    if (e.key === 'Tab') { const f = focusable(); if (!f.length) { e.preventDefault(); box.focus(); return; } const i = f.indexOf(document.activeElement);
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && (i < 0 || i === f.length - 1)) { e.preventDefault(); f[0].focus(); } } // Tab stays inside the dialog
  };
  document.addEventListener('keydown', keys, true);
  new MutationObserver((ms, ob) => { if (m.isConnected) return; ob.disconnect(); document.removeEventListener('keydown', keys, true); if (back && back.isConnected && !document.querySelector('.modal') && (document.activeElement === document.body || !document.activeElement)) { try { back.focus({ preventScroll: true }); } catch (e) {} } }).observe(document.body, { childList: true });
  setTimeout(() => { if (!m.isConnected || box.contains(document.activeElement)) return; const fld = box.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not([disabled]),textarea:not([disabled])'); try { (fld || box).focus({ preventScroll: true }); } catch (e) {} }, 0);
  return m;
}
async function openVersions() {
  if (!state.docId) return;
  const m = modal('<div class="verlist"><div style="display:flex;align-items:center;gap:8px;margin-bottom:6px"><b>Version history</b><span class="grow"></span><button class="btn" data-v="save">Save a version now</button><button class="btn" data-x="cancel">Close</button></div><div class="vrows"><span class="hint">Loading…</span></div><p class="hint">Raw copies are saved automatically before every clean-up, and once a day while you work. Restoring keeps your current version too.</p></div>');
  const draw = async () => {
    let vs = []; try { vs = await Store.versions(state.docId); } catch (e) {}
    m.querySelector('.vrows').innerHTML = vs.length ? vs.map(v => '<div class="vrow"><b>' + esc(v.label) + '</b><span class="hint">' + esc(fmtDate(v.created)) + ' · ' + v.blocks.length + ' blocks</span><span class="grow"></span><button class="btn" data-v="peek" data-id="' + v.id + '">Preview</button><button class="btn go" data-v="restore" data-id="' + v.id + '">Restore</button></div>').join('') : '<p class="hint">No saved versions yet.</p>';
    m._vs = vs;
  };
  draw();
  m.addEventListener('click', async e => {
    const a = e.target.closest('[data-v]'); if (!a) return;
    if (a.dataset.v === 'save') { await Store.saveVersion(state.docId, 'Saved by you', ordered()); draw(); toast('Version saved'); return; }
    const v = (m._vs || []).find(x => x.id === a.dataset.id); if (!v) return;
    if (a.dataset.v === 'peek') { const w = modal('<div style="max-width:760px"><b>' + esc(v.label) + '</b> <span class="hint">' + esc(fmtDate(v.created)) + '</span><div class="paper" style="margin-top:10px;padding:20px 26px">' + v.blocks.sort((x, y) => x.pos - y.pos).map(b => '<div class="view" style="margin-bottom:6px">' + viewHtml(b) + '</div>').join('') + '</div><div style="text-align:right;margin-top:8px"><button class="btn" data-x="cancel">Close</button></div></div>'); return; }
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

// ---------------------------------------------------------------- interactive explanations
function widgetDoc(html, id) {
  // the frame reports how tall its content is, so the box can grow to show all of it
  const fit = id ? '<script>(function(){var last=0,t=0;function send(){var d=document.documentElement,b=document.body;var h=Math.max(b?b.scrollHeight:0,b?b.offsetHeight:0,d.offsetHeight);if(Math.abs(h-last)>3){last=h;parent.postMessage({nbWidgetH:h,id:' + JSON.stringify(String(id)) + '},"*");}}function q(){clearTimeout(t);t=setTimeout(send,60);}addEventListener("load",function(){send();setTimeout(send,400);setTimeout(send,1500);});try{new ResizeObserver(q).observe(document.documentElement);}catch(e){}addEventListener("click",function(){setTimeout(send,120);},true);addEventListener("input",q,true);})();<\/script>' : '';
  const base = '<style>html,body{margin:0;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;color:#1B2430;background:#fff}body{padding:12px}input[type=range]{width:100%}button{font:inherit}</style>' + fit + visInject(html);
  if (/<html[\s>]/i.test(html)) return /<head[\s>]/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + base) : html.replace(/<html[^>]*>/i, m => m + '<head>' + base + '</head>');
  return '<!doctype html><html><head><meta charset="utf-8">' + base + '</head><body>' + html + '</body></html>';
}
// interactive boxes: fit to their content (unless you sized the box yourself), or drag the bar under them
const WFIT = {};
window.addEventListener('message', e => {
  const d = e.data; if (!d || typeof d.nbWidgetH !== 'number' || !d.id) return;
  const f = document.querySelector('iframe[data-wid="' + CSS.escape(String(d.id)) + '"]'); if (!f || e.source !== f.contentWindow) return;
  const b = state.blocks.get(d.id); if (!b || b.hUser) return;
  const w = WFIT[d.id] = WFIT[d.id] || { n: 0, t: Date.now() };
  if (Date.now() - w.t > 3000) { w.n = 0; w.t = Date.now(); }
  if (++w.n > 12) return; // content that grows with its own box (100vh layouts) would never settle
  const h = Math.max(140, Math.min(2400, Math.ceil(d.nbWidgetH) + 4));
  if (Math.abs(h - f.getBoundingClientRect().height) < 4) return;
  f.style.height = h + 'px';
  if (Math.abs((b.h || 0) - h) > 8) { b.h = h; clearTimeout(w.save); w.save = setTimeout(() => Store.saveBlock(state.docId, b, 0), 1500); }
});
['click', 'mousedown'].forEach(n => window.addEventListener(n, e => { if (e.target.closest && e.target.closest('[data-wsize]')) e.stopPropagation(); }, true)); // the resize bar never selects or edits the block
window.addEventListener('pointerdown', e => {
  const bar = e.target.closest && e.target.closest('[data-wsize]'); if (!bar) return;
  e.stopPropagation();
  const id = bar.dataset.wsize; const f = bar.parentElement.querySelector('iframe'); const b = state.blocks.get(id); if (!f || !b) return;
  e.preventDefault();
  const w0 = WFIT['t' + id] || 0; if (Date.now() - w0 < 450) { WFIT['t' + id] = 0; fitWidget(b, f); return; } WFIT['t' + id] = Date.now(); /* double-click or double-tap fits the box to its content again */ const y0 = e.clientY, h0 = f.getBoundingClientRect().height; f.style.pointerEvents = 'none'; bar.setPointerCapture(e.pointerId); bar.classList.add('on');
  const mv = ev => { f.style.height = Math.max(120, Math.min(3000, h0 + ev.clientY - y0)) + 'px'; };
  const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); bar.classList.remove('on'); f.style.pointerEvents = '';
    const h = Math.round(f.getBoundingClientRect().height); if (Math.abs(h - h0) > 2) { b.h = h; b.hUser = true; Store.saveBlock(state.docId, b, 0); } };
  bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
}, true);
function fitWidget(b, f) { delete b.hUser; delete WFIT[b.id]; Store.saveBlock(state.docId, b, 0); f.srcdoc = widgetDoc(b.html, b.id); toast('Fitting the box to its content'); }
function askWidget(afterId, fromBlock) {
  const b = fromBlock ? state.blocks.get(afterId) : null;
  const m = modal('<div style="width:min(520px,calc(100vw - 48px))"><b>✦ Interactive explanation</b><p class="hint">Describe what you want to play with. Claude builds a small simulation or diagram with sliders.</p><textarea class="inlinein" rows="3" style="font:14px var(--f-ui)" placeholder="e.g. show how the Binomial(n, p) histogram approaches a Normal as n grows"></textarea><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Build it</button></div></div>');
  const ta = m.querySelector('textarea');
  // pre-fill only "Theorem 3 (title)"; the block's full source goes to Claude separately (buildWidget reads it via `from`)
  if (b) { const n = state.nums[b.id] || {}; const K = KINDS[b.kind] || {}; const lab = b.type === 'box' ? ((K.num || K.own) && n.label ? n.label : K.label || '') + (b.title ? ' (' + plain(b.title.replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || '')) + ')' : '') : b.type === 'math' ? 'Equation ' + (n.label || '') : /^h[123]$/.test(b.type) ? plain(b.text || '') : 'this part of my notes'; ta.value = 'Build intuition for ' + lab.trim(); }
  ta.focus();
  m.querySelector('[data-x="go"]').onclick = () => { const ask = ta.value.trim(); if (!ask) return; m.remove(); const w = insertAfter(afterId, 'widget', Object.assign({ ask, h: 420 }, b ? { from: b.id } : {}), false); buildWidget(w.id); };
}
// ✦ Create a visual / an animated visual: one figure in the style of her slides, about this block, these blocks or the selected words.
// It is an interactive block (b.vk = 'deck' or 'deckanim') with the visual loop: versions, pointing at what confuses her, Fix it.
function askVisual(ids, anim, quote) {
  ids = (ids || []).filter(x => state.blocks.get(x)); const b = ids.length === 1 ? state.blocks.get(ids[0]) : null; let lab = '';
  if (quote) lab = '“' + (quote.length > 90 ? quote.slice(0, 90) + '…' : quote) + '”';
  else if (b) { const n = state.nums[b.id] || {}; const K = KINDS[b.kind] || {};
    lab = b.type === 'box' ? ((K.num || K.own) && n.label ? n.label : K.label || '') + (b.title ? ' (' + plain(b.title.replace(/@\[([^\]]+)\]/g, (x, id) => (state.nums[id] || {}).label || '')) + ')' : '')
      : b.type === 'math' ? 'Equation ' + (n.label || '') : /^h[123]$/.test(b.type) ? plain(b.text || '') : ''; }
  else if (ids.length) lab = 'these ' + ids.length + ' blocks';
  const m = modal('<div style="width:min(540px,calc(100vw - 48px))"><b>✦ ' + (anim ? 'Animated visual' : 'Visual') + '</b><p class="hint">Claude Opus (high effort) draws one figure in the style of your Catch-Up Deck slides: numbered stages with a small worked example, short captions and one takeaway' + (anim ? ', built up step by step with a caption for each step' : '') + '. It takes three to six minutes; you can keep working meanwhile.</p><textarea class="inlinein" rows="3" style="font:14px var(--f-ui)" placeholder="What should it show? e.g. how the generator turns scores into odds and draws one code"></textarea><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Draw it</button></div></div>');
  const ta = m.querySelector('textarea'); if (lab.trim()) ta.value = 'The idea behind ' + lab.trim(); else if (b) ta.value = 'The idea in this part of my notes'; ta.focus();
  const go = () => { const ask = ta.value.trim(); if (!ask) { ta.focus(); return; } m.remove();
    const after = ids.length ? ids[ids.length - 1] : (state.editing || selIds().pop() || state.order[state.order.length - 1]);
    const w = insertAfter(after, 'widget', Object.assign({ ask, h: anim ? 600 : 520, vk: anim ? 'deckanim' : 'deck' }, ids.length ? { from: ids[0], fromIds: ids } : {}, quote ? { quote: String(quote).slice(0, 1500) } : {}), false);
    if (w) VLB.start(w.id); };
  m.querySelector('[data-x="go"]').onclick = go;
  ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); go(); } });
}
async function buildWidget(id) {
  const b = state.blocks.get(id); if (!b) return;
  const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
  const el = $('b-' + id); b.html = ''; el.querySelector('.slot').innerHTML = ''; renderBlock(b);
  const m = state.docs.get(state.docId) || {};
  try {
    const fb = b.from && state.blocks.get(b.from);
    const r = await sample('Build a small, self-contained interactive explanation for a student in ' + (m.course || 'a math/statistics course') + '.\nRequest: ' + b.ask + '\n\n' + (fb ? 'The part of their notes it is about (LaTeX):\n' + aiSrc(fb).slice(0, 4000) + '\n\n' : '') + 'Their notes around it, for notation:\n' + docContextNear(fb ? fb.id : id, 3500) + '\n\nUse the notes\' own symbols and names. Write every label, caption and number in plain Unicode (e.g. μ, σ², Xₙ, ≤, ∑) — never LaTeX or $…$, since nothing renders it.\n\nRules: reply with ONE complete HTML document only (no prose, no markdown fences). Plain HTML + CSS + vanilla JavaScript in inline <script> and <style>; NO external scripts, fonts, images or network requests. Use <canvas> or inline <svg>. Include clearly labeled sliders/buttons, a one-sentence caption explaining what to notice, and live-updating numbers. Fit within 100% width and about ' + (b.h || 420) + 'px height. Light background, dark text. Keep the code under 9000 characters.', { modelTier: 'default' });
    let html = r.text.trim().replace(/^```(?:html)?\s*|\s*```$/g, ''); const i = html.search(/<!doctype|<html/i); if (i > 0) html = html.slice(i);
    if (html.length > 200000) html = html.slice(0, 200000);
    b.html = html; Store.saveBlock(state.docId, b, 0);
  } catch (e) { toast(sampleErr(e)); }
  el.querySelector('.slot').innerHTML = ''; el.querySelector('.slot').dataset.sig = ''; renderBlock(b);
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
  const htmlOf = e => e.k === 'h' ? '<span style="font-family:Georgia,\'Times New Roman\',serif;' + (e.b ? 'font-weight:bold;' : '') + (e.i ? 'font-style:italic;' : '') + '">' + esc(e.text) + '</span>' : km(e.tex, e.k === 'dm');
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
    else if (b.type === 'code') P.code = String(b.text || '');
    else if (b.type === 'image') { if (!(b.img && (b.img.asset || b.img.data))) continue; P.cap = nInline(C.parseInline(b.img.cap || ''), Object.assign({}, base, { size: 9.5 }), [], reg); P.figLabel = (state.nums[b.id] || {}).label; }
    else if (b.type === 'ink') { if (!Ink.has(b.ink)) continue; P.cap = nInline(C.parseInline(b.ink.cap || ''), Object.assign({}, base, { size: 9.5 }), [], reg); P.figLabel = (state.nums[b.id] || {}).label; }
    else if (b.type === 'divider') P.rule = true;
    else continue;
    if (o.comments) {
      const CS = Object.assign({}, base, { size: 9.5 }); const list = (b.comments || []).filter(c => !c.resolved && ((c.text || '').trim() || (c.replies || []).length));
      if (list.length) P.cmts = list.map(c => { const num = ++cmtNo; return { num, who: c.who, region: c.region || null, head: nInline([{ t: 'text', v: 'Comment ' + num + ' · ' + (c.who === 'claude' ? 'Claude' : 'My note') + (c.region ? ' (on the marked area)' : '') }], Object.assign({}, CS, { b: true, color: '#7A3E9D' }), [], reg), quote: c.quote && !c.region ? nInline(C.parseInline('“' + (c.quote.length > 180 ? c.quote.slice(0, 180) + '…' : c.quote) + '”'), Object.assign({}, CS, { i: true, color: '#5C6773' }), [], reg) : null, paras: nParas(c.text || '', CS, reg), replies: (c.replies || []).filter(r => (r.text || '').trim()).map(r => ({ lead: nInline([{ t: 'text', v: (r.who === 'claude' ? 'Claude:' : 'Me:') }], Object.assign({}, CS, { b: true, color: r.who === 'claude' ? '#7A3E9D' : NPDF_INK }), [], reg), paras: nParas(r.text, CS, reg) })) }; });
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
  const paras = (list, x0, width, lead, fsz) => {
    let r = null; const FS = fsz || BODY;
    list.forEach((p, i) => {
      const items = i === 0 && lead ? lead.concat([{ k: 's', st: Object.assign({}, base, { size: FS }) }], p.items) : p.items;
      if (p.kind === 'li') { const ind = (p.lvl || 0) * 16; const lw = nMeasure(p.label + ' ', 'r', FS); need(FS * 1.4); op('BT 0 Tr ' + pdfRgb(NPDF_INK) + ' rg /F1 ' + FS + ' Tf 1 0 0 1 ' + PF(x0 + 4 + ind) + ' ' + Y(y + FS * 1.05) + ' Tm (' + winAnsiLossy(p.label) + ') Tj ET'); r = flow(items, x0 + ind + Math.max(16, lw + 6), width - ind - Math.max(16, lw + 6), { size: FS }); y += 1.5; }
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
  for (const P of plan) {
    const b = P.b;
    if (cur && !anchors[b.id]) anchors[b.id] = { page: cur, y };
    if (b.aside) { box = { col: '#7A3E9D', x0: mar - 8, w: CWd + 16, bar: 2, dash: true, bg: false, y0: y, at: cur.ops.length, padB: 0 }; }
    if (P.items) { y += P.size > 14 ? 10 : 7; need(P.size * 3.2); flow(P.items, mar, CWd, { size: P.size, lh: 1.25 }); if (P.size > 14) { op(pdfRgb('#E8ECF0') + ' RG 0.5 w ' + PF(mar) + ' ' + Y(y + 1) + ' m ' + PF(W - mar) + ' ' + Y(y + 1) + ' l S'); y += 4; } y += 3; }
    else if (P.eq) { const e = P.eq.e; need((e.h || 20) + 12); const y0 = y; flow([P.eq], mar, CWd); if (P.num) op('BT 0 Tr ' + pdfRgb(NPDF_INK) + ' rg /F1 ' + BODY + ' Tf 1 0 0 1 ' + PF(W - mar - nMeasure(P.num, 'r', BODY)) + ' ' + Y((y0 + y) / 2 + BODY * 0.35) + ' Tm (' + winAnsiLossy(P.num) + ') Tj ET'); y += 4; }
    else if (P.col) {
      y += 6; const heavy = P.heavy;
      if (heavy) {
        need(BODY * 4.2); const hh = 17; const yb = y; box = { col: P.col, x0: mar, w: CWd, bg: true, bgA: 0.05, frame: true, y0: yb, at: cur.ops.length, padB: 6 };
        fillRect(mar, y, CWd, hh, P.col); const sy = y; y += 1; flow(P.head, mar + 7, CWd - 14, { size: 10.5, lh: 1.25 }); y = Math.max(y, sy + hh) + 5;
        const r = paras(P.paras, mar + 8, CWd - 16, null); y += 1; closeSeg(); box = null; y += 6;
      } else {
        need(BODY * 2.6); const proofish = P.kind === 'proof' || P.kind === 'sol';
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
      const fs = 9; const cwid = nMeasure('M', 'c', fs); const maxc = Math.max(10, Math.floor((CWd - 14) / cwid));
      // coloured segments → visual lines (wrapping long lines by character count, Courier is monospaced)
      const vlines = [[]]; let col = 0;
      for (const sg of nCodeSegs(P.code, b.lang)) { const parts = sg.t.split('\n'); parts.forEach((pt, k) => { if (k) { vlines.push([]); col = 0; } while (pt.length) { const take = Math.min(pt.length, maxc - col); vlines[vlines.length - 1].push({ t: pt.slice(0, take), c: sg.c, i: sg.i, col }); col += take; pt = pt.slice(take); if (col >= maxc && pt.length) { vlines.push([]); col = 0; } } }); }
      while (vlines.length > 1 && !vlines[vlines.length - 1].length) vlines.pop();
      need(12 + Math.min(3, vlines.length) * fs * 1.38); y += 3; box = { col: '#D0D7DE', x0: mar, w: CWd, bg: true, bgA: 1, frame: false, y0: y, at: cur.ops.length, padB: 4 }; box.bgCol = '#F6F8FA'; y += 5;
      if (b.lang) { op('BT 0 Tr ' + pdfRgb('#6E7781') + ' rg /F1 7.5 Tf 1 0 0 1 ' + PF(W - mar - 6 - nMeasure(b.lang, 'r', 7.5)) + ' ' + Y(y + 6) + ' Tm (' + winAnsiLossy(b.lang) + ') Tj ET'); }
      for (const ln of vlines) { need(fs * 1.38); let t = ''; for (const sg of ln) { if (!sg.t) continue; t += 'BT 0 Tr ' + pdfRgb(sg.c) + ' rg /' + (sg.i ? 'F6' : 'F5') + ' ' + fs + ' Tf 1 0 0 1 ' + PF(mar + 7 + sg.col * cwid) + ' ' + Y(y + fs) + ' Tm (' + winAnsiLossy(sg.t.replace(/\t/g, '    ')) + ') Tj ET\n'; } if (t) op(t); y += fs * 1.38; }
      closeSeg(); box = null; y += 10;
    }
    else if (b.type === 'image') {
      try {
        const blob = await (await fetch(imgSrc(b.img))).blob(); const bmp = await createImageBitmap(blob); let bytes = new Uint8Array(await blob.arrayBuffer());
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
  const nm = ((m0.title || 'Notes').replace(/[\\/:*?"<>|]+/g, '').trim() || 'notes');
  const sizes = Object.entries(PDF_SIZES).filter(([k]) => k !== 'fit');
  const m = modal('<div class="pdfx"><b>Save as PDF</b><p class="hint" style="margin:4px 0 12px">Real, selectable text; equations come out sharp; drawings stay vector.</p>' +
    '<label class="pxr"><span>Page size</span><select data-p="size">' + sizes.map(([k, v]) => '<option value="' + k + '"' + ((last.size || 'letter') === k ? ' selected' : '') + '>' + v[0] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Margins</span><select data-p="mar">' + [['36', 'Narrow (½ in)'], ['54', 'Normal (¾ in)'], ['72', 'Wide (1 in)']].map(x => '<option value="' + x[0] + '"' + (String(last.mar || 54) === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
    '<label class="pxr"><span>Orientation</span><select data-p="ori"><option value="portrait"' + (last.ori !== 'landscape' ? ' selected' : '') + '>Portrait</option><option value="landscape"' + (last.ori === 'landscape' ? ' selected' : '') + '>Landscape</option></select></label>' +
    '<label class="pxr"><span>File name</span><input data-p="name" value="' + esc(nm) + '"><small class="hint">.pdf</small></label>' +
    '<label class="pxr"><span>For</span><select data-p="preset"><option value="notes"' + (last.handin ? '' : ' selected') + '>My notes</option><option value="handin"' + (last.handin ? ' selected' : '') + ' title="No highlights, comments or asides; empty solution boxes are left out">Handing in (clean)</option></select></label>' +
    '<p class="hint" style="margin:8px 0 0 104px">Exports what you see in the <b>' + ({ all: 'All', main: 'Main', results: 'Results', marked: 'Marked' }[state.view || 'all'] || 'All') + '</b> view' + (state.view && state.view !== 'all' ? ' — switch to All for everything' : '') + '.</p>' +
    (state.view === 'main' || state.view === 'results' || state.view === 'marked' ? '' : '<label class="hint pxc"><input type="checkbox" data-p="asides"' + (last.asides !== false ? ' checked' : '') + '> include asides</label>') +
    '<label class="hint pxc"><input type="checkbox" data-p="cmts"' + (withCmts ? ' checked' : '') + '> include comments <small>(yours and Claude’s, with replies, under the text they’re on)</small></label>' +
    '<div class="pxst hint"></div><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-p="go">Save PDF</button></div></div>');
  const q = s => m.querySelector('[data-p="' + s + '"]');
  // hand-in preset: the comments / asides boxes are switched off (and greyed) while it is chosen
  const syncPreset = () => { const h = q('preset').value === 'handin'; ['cmts', 'asides'].forEach(k => { const x = q(k); if (!x) return; if (h) { x.dataset.was = x.dataset.was || (x.checked ? '1' : '0'); x.checked = false; } else if (x.dataset.was) { x.checked = x.dataset.was === '1'; delete x.dataset.was; } x.disabled = h; }); };
  q('preset').addEventListener('change', syncPreset); syncPreset();
  q('go').addEventListener('click', async () => {
    const handin = q('preset').value === 'handin';
    const o = { comments: !handin && q('cmts').checked, size: q('size').value, mar: +q('mar').value, ori: q('ori').value, asides: handin ? false : q('asides') ? q('asides').checked : true }; lsSet('nb.npdfopts', JSON.stringify(Object.assign({}, o, handin ? { handin: true, asides: last.asides, comments: undefined } : {}))); o.view = state.view || 'all'; o.handin = handin;
    const go = q('go'); go.disabled = true; const st = m.querySelector('.pxst'); st.textContent = 'Laying out the pages…';
    try { if (state.editing) stopEdit(); const blob = await exportNotesPdf(Object.assign(o, { onProg: t => { st.textContent = t; } }, o)); const fn = (q('name').value.trim() || nm).replace(/\.pdf$/i, '') + (o.comments ? ' (with comments)' : '') + '.pdf';
      if (await saveFile(fn, blob)) { m.remove(); if (o.skipped) toast('Saved ' + fn + ' — ' + o.skipped + ' empty solution box' + (o.skipped > 1 ? 'es' : '') + ' left out'); } else { st.textContent = 'Not saved — try again.'; go.disabled = false; } } // the dialog stays open unless the PDF was saved
    catch (e) { console.error(e); st.textContent = 'Couldn’t make the PDF: ' + ((e && e.message) || e); go.disabled = false; }
  });
}
Object.assign(window.__nb || (window.__nb = {}), { exportNotesPdf, nRasterAll });

// ---------------------------------------------------------------- typed notes: zoom the page in and out (handwritten notes have their own zoom)
var TZ = {
  z: Math.max(0.5, Math.min(2.5, +(lsGet('nb.tzoom') || 1) || 1)), steps: [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5],
  pw: 0,
  apply() { const ink = isInkDoc(); document.body.style.setProperty('--tz', ink ? '1' : String(TZ.z)); if (TZ.z !== 1 && !ink && TZ.pw) { document.body.style.setProperty('--pw', TZ.pw + 'px'); document.body.classList.add('tzfix'); } else { document.body.classList.remove('tzfix'); document.body.style.removeProperty('--pw'); if (TZ.z === 1) TZ.pw = 0; } },
  set(z, cx, cy) {
    z = Math.max(0.5, Math.min(2.5, Math.round(z * 100) / 100)); if (z === TZ.z || isInkDoc()) return;
    const sc = $('scroll'), paper = $('paper'), r = sc.getBoundingClientRect();
    if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 3; }
    const P0 = paper.getBoundingClientRect(); const k = z / TZ.z; const dx = cx - P0.left, dy = cy - P0.top;
    // keep the page's line width fixed while zoomed, so text never re-wraps and the spot under your pointer stays put
    if (!TZ.pw) TZ.pw = TZ.natural();
    TZ.z = z; lsSet('nb.tzoom', String(z)); TZ.apply();
    const P1 = paper.getBoundingClientRect();
    sc.scrollLeft += (P1.left + dx * k) - cx; sc.scrollTop += (P1.top + dy * k) - cy;
    hidePreview(); if (state.editing) drawArrowsFor(state.editing); else clearArrows();
    if (typeof layoutCmts === 'function') requestAnimationFrame(layoutCmts);
  },
  // the page's natural width (at 100%) for the current layout: measured with the zoom briefly switched off
  natural() { const b = document.body, had = b.classList.contains('tzfix'), tz = b.style.getPropertyValue('--tz');
    b.classList.remove('tzfix'); b.style.setProperty('--tz', '1'); const w = $('paper').getBoundingClientRect().width;
    if (had) b.classList.add('tzfix'); b.style.setProperty('--tz', tz); return w; },
  // the side panel, sidebar or window changed size: re-measure so the page uses the room it now has
  refit() { if (TZ.z === 1 || isInkDoc() || !TZ.pw) return; const w = TZ.natural(); if (w > 0 && Math.abs(w - TZ.pw) > 1) { TZ.pw = w; TZ.apply(); if (typeof layoutCmts === 'function') requestAnimationFrame(layoutCmts); } },
  step(d) { const s = TZ.steps; let i = s.findIndex(v => v >= TZ.z - 0.001); if (i < 0) i = s.length - 1; if (d > 0) i = s[i] > TZ.z + 0.001 ? i : i + 1; else i = i - 1; TZ.set(s[Math.max(0, Math.min(s.length - 1, i))]); }
};
TZ.apply();
// Ctrl/⌘ + scroll wheel, and trackpad pinch (which arrives as Ctrl + wheel)
$('scroll').addEventListener('wheel', e => { if (isInkDoc() || !(e.ctrlKey || e.metaKey) || e.target.closest('.rpanel,.modal')) return; e.preventDefault(); TZ.set(TZ.z * Math.exp(-Math.max(-20, Math.min(20, e.deltaY)) * 0.01), e.clientX, e.clientY); }, { passive: false });
// Ctrl/⌘ +, −, 0
document.addEventListener('keydown', e => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || isInkDoc()) return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); TZ.step(1); } else if (e.key === '-' || e.key === '_') { e.preventDefault(); TZ.step(-1); } else if (e.key === '0') { e.preventDefault(); TZ.set(1); }
});
// two-finger pinch on a touch screen
(function () {
  let p0 = null;
  const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  $('scroll').addEventListener('touchstart', e => { if (isInkDoc() || e.touches.length !== 2) return; p0 = { d: dist(e.touches), z: TZ.z }; }, { passive: true });
  $('scroll').addEventListener('touchmove', e => { if (!p0 || e.touches.length !== 2 || isInkDoc()) return; e.preventDefault(); const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2; TZ.set(p0.z * dist(e.touches) / p0.d, cx, cy); }, { passive: false });
  $('scroll').addEventListener('touchend', e => { if (e.touches.length < 2) p0 = null; }, { passive: true });
})();

(function () { let w = 0, raf = 0; const sc = $('scroll'); if (!sc || typeof ResizeObserver === 'undefined') return;
  new ResizeObserver(() => { if (Math.abs(sc.clientWidth - w) < 2) return; w = sc.clientWidth; cancelAnimationFrame(raf); raf = requestAnimationFrame(() => TZ.refit()); }).observe(sc); })();
// ---------------------------------------------------------------- scratch paper: draw / type beside the notes, kept per lecture, insert when useful
const SCR_PAGE = 1300;
const Scratch = {
  docId: null, b: null, text: '', hist: [], hi: -1, t: 0, dirty: false,
  clean(ink) { return JSON.parse(JSON.stringify(ink, (k, v) => k.startsWith('_') ? undefined : v)); },
  async load() {
    const docId = state.docId; let d = null;
    try { if (Store.mode === 'db') { const x = await Store.db.doc('docs/' + docId + '/chat/scratch').get(); d = x.exists ? plainData(x) : null;
        const nx = (d && d.ink && d.ink.nx) || 0; this.snx = nx; this.ssig = [];
        for (let i = 1; i <= nx; i++) { const c = await Store.db.doc('docs/' + docId + '/chat/scratch-' + i).get(); const part = c.exists ? (plainData(c).strokes || []) : []; this.ssig[i] = chunkSig(part); d.ink.strokes = (d.ink.strokes || []).concat(part); }
        if (d && d.ink) delete d.ink.nx; } else d = JSON.parse(lsGet('nb.scratch.' + docId) || 'null'); } catch (e) {}
    if (this.b) delete Ink.ext[this.b.id];
    this.docId = docId; this.text = (d && d.text) || '';
    this.b = { id: 'scratch-' + docId, type: 'ink', ink: (d && d.ink) || { w: 1000, h: 1300, bg: 'grid', strokes: [], shapes: [] }, _save: () => this.changed() };
    Ink.ext[this.b.id] = this.b; this.hist = [this.snapInk()]; this.hi = 0;
  },
  // whiteboard: the board grows by itself when you write near the right or bottom edge
  grow() {
    const ink = this.b && this.b.ink; if (!ink) return false; let x1 = 0, y1 = 0; const S = ink.strokes || [];
    for (let i = Math.max(0, S.length - 3); i < S.length; i++) { const bb = Ink.bboxOf(S[i], ink); x1 = Math.max(x1, bb.x + bb.w); y1 = Math.max(y1, bb.y + bb.h); }
    for (const sh of ink.shapes || []) { x1 = Math.max(x1, (sh.x || 0) + (sh.w || 0), sh.x1 || 0, sh.x2 || 0); y1 = Math.max(y1, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0); }
    let g = false; if (y1 > (ink.h || 1300) - 220) { ink.h = Math.ceil(y1 + 700); g = true; } if (x1 > (ink.w || 1000) - 120) { ink.w = Math.ceil(x1 + 400); g = true; }
    return g;
  },
  // undo history without serialising the whole board each stroke: strokes are copied shallowly (their point strings are shared)
  snapInk() { const { strokes, ...rest } = this.b.ink; return { s: (strokes || []).map(st => { const c = {}; for (const k in st) if (k[0] !== '_') c[k] = st[k]; return c; }), o: JSON.stringify(this.clean(rest)) }; },
  sameInk(a, b) { if (!a || !b || a.o !== b.o || a.s.length !== b.s.length) return false; for (let i = 0; i < a.s.length; i++) { const x = a.s[i], y = b.s[i]; if (x.z !== y.z || x.c !== y.c || x.w !== y.w || x.t !== y.t || x.p !== y.p) return false; } return true; },
  fromSnap(v) { return Object.assign(JSON.parse(v.o), { strokes: v.s.map(x => Object.assign({}, x, x.p ? { p: x.p.slice() } : {})) }); },
  changed() { // after every stroke / edit: remember it for undo, save soon
    if (this.grow()) this.resized();
    const v = this.snapInk(); if (!this.sameInk(v, this.hist[this.hi])) { this.hist.length = this.hi + 1; this.hist.push(v); if (this.hist.length > 60) this.hist.shift(); this.hi = this.hist.length - 1; }
    this.dirty = true; clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 900);
  },
  flush() {
    clearTimeout(this.t); if (!this.dirty || !this.b || !this.docId) return; this.dirty = false;
    const docId = this.docId, data = { ink: this.clean(this.b.ink), text: this.text, updated: now() };
    try { if (Store.mode === 'db') { // a big board is saved in chunks (each saved record is limited in size); only changed chunks are written
        const S = data.ink.strokes || []; const nx = S.length > INK_CHUNK ? Math.ceil(S.length / INK_CHUNK) - 1 : 0; const old = this.snx || 0; const sig = this.ssig || (this.ssig = []); const w = [];
        for (let i = 1; i <= nx; i++) { const part = S.slice(i * INK_CHUNK, (i + 1) * INK_CHUNK); const sg = chunkSig(part); if (sig[i] === sg && i <= old) continue; sig[i] = sg; w.push(() => Store.db.doc('docs/' + docId + '/chat/scratch-' + i).set({ strokes: part })); }
        for (let i = nx + 1; i <= old; i++) { sig[i] = undefined; w.push(() => Store.db.doc('docs/' + docId + '/chat/scratch-' + i).delete()); }
        this.snx = nx; const head = Object.assign({}, data, { ink: Object.assign({}, data.ink, { strokes: S.slice(0, INK_CHUNK), nx }) });
        Store.write('scratch:' + docId, async () => { try { for (const f of w) await f(); await Store.db.doc('docs/' + docId + '/chat/scratch').set(head); } catch (e) { this.ssig = []; throw e; } }); } else lsSet('nb.scratch.' + docId, JSON.stringify(data)); } catch (e) { toast('Couldn’t save the scratch paper'); }
  },
  undo(dir) { const j = this.hi + dir; if (j < 0 || j >= this.hist.length) return; this.hi = j; this.b.ink = this.fromSnap(this.hist[j]); const c = Ink.ctl[this.b.id]; if (c) { c.sel.clear(); c.repaint(); } this.dirty = true; this.flush(); },
  empty() { const k = this.b && this.b.ink; return !k || (!(k.strokes || []).length && !(k.shapes || []).length); },
  render(host) {
    if (!state.docId) { host.innerHTML = '<p class="hint" style="padding:12px">Open a note first.</p>'; return; }
    if (this.docId !== state.docId || !this.b) { host.innerHTML = '<p class="hint" style="padding:12px">Loading…</p>'; this.flush(); this.load().then(() => { if (Panel.scr) this.render($('rbody2')); }); return; }
    const ink = this.b.ink; if (Ink.tool === 'cbox') { try { Ink.setTool('pen'); } catch (e) {} }
    const b = (k, ic, t) => '<button class="btn ib" data-sc="' + k + '" title="' + t + '" aria-label="' + t + '">' + ic + '</button>', I = Panel.IC;
    host.innerHTML = '<div class="scr"><div class="inkbar" data-tool="' + esc(Ink.tool) + '" data-mode="block">' + Ink.toolsHtml() + '</div>' +
      '<div class="scrpad">' + Ink.boxHtml(this.b, 'edit') + '</div>' +
      '<div class="scrrow">' + b('undo', I.undo, 'Undo') + b('redo', I.redo, 'Redo') + '<span class="vsep"></span><span class="scrzoom"><button class="btn ib" data-sz="-" title="Zoom out (Ctrl + scroll, or pinch)" aria-label="Zoom out">−</button><button class="btn ib" data-sz="0" title="Back to 100%">' + Math.round(this.z * 100) + '%</button><button class="btn ib" data-sz="+" title="Zoom in" aria-label="Zoom in">+</button></span>' +
      '<button class="btn ib" data-sc="more" title="More" aria-label="More" aria-haspopup="true">⋯</button><span class="grow"></span><button class="btn go" data-sc="ins" title="Copy the drawing into your notes, after the block you’re in">Put in notes</button></div></div>';
    const wrap = host.querySelector('.scr'); Ink.wire(wrap, this.b.id, 'block');
    this.applyZoom(wrap);
    wrap.querySelector('.scrzoom').addEventListener('click', e => { const k = e.target.closest('[data-sz]'); if (!k) return; const v = k.dataset.sz; this.zoomTo(wrap, v === '0' ? 1 : this.z * (v === '+' ? 1.25 : 0.8)); });
    const pad = wrap.querySelector('.scrpad');
    // short scratch area (under the reading / chat): one-row toolbar and no footnote, so the board keeps most of the height
    const tight = () => wrap.classList.toggle('tight', wrap.clientHeight > 0 && wrap.clientHeight < 560); tight(); if (window.ResizeObserver) { if (this.ro2) this.ro2.disconnect(); this.ro2 = new ResizeObserver(tight); this.ro2.observe(wrap); }
    if (window.ResizeObserver) { let pw0 = 0, ph0 = 0, rq = 0; if (this.ro) this.ro.disconnect(); this.ro = new ResizeObserver(() => { if (Math.abs(pad.clientWidth - pw0) < 2 && Math.abs(pad.clientHeight - ph0) < 2) return; const first = !pw0; pw0 = pad.clientWidth; ph0 = pad.clientHeight; if (first || this.gz) return; cancelAnimationFrame(rq); rq = requestAnimationFrame(() => this.resized()); }); this.ro.observe(pad); }
    pad.addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); e.stopPropagation(); const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; this.zoomLive(wrap, this.liveZ() * Math.exp(-d * 0.0022), e.clientX, e.clientY); clearTimeout(this.gzT); this.gzT = setTimeout(() => this.zoomCommit(wrap), 160); }, { passive: false });
    let g0 = 1; pad.addEventListener('gesturestart', e => { e.preventDefault(); g0 = this.z; }); pad.addEventListener('gesturechange', e => { e.preventDefault(); this.zoomLive(wrap, g0 * e.scale, e.clientX, e.clientY); }); pad.addEventListener('gestureend', e => { e.preventDefault(); this.zoomCommit(wrap); });
    pad.addEventListener('pointerdown', () => { if (this.gz) this.zoomCommit(wrap); }, true);
    let pin = null; const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    pad.addEventListener('touchstart', e => { if (e.touches.length >= 2) { pin = { d: dist(e.touches), z: this.z }; const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = true; const c = Ink.ctl[this.b.id]; if (c && c.cancel) c.cancel(); } }, { passive: true });
    pad.addEventListener('touchmove', e => { if (!pin || e.touches.length !== 2) return; e.preventDefault(); const t = e.touches; this.zoomLive(wrap, pin.z * dist(t) / pin.d, (t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2); }, { passive: false });
    pad.addEventListener('touchend', e => { if (e.touches.length < 2) { if (pin) this.zoomCommit(wrap); pin = null; } if (!e.touches.length) { const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = false; } });
    pad.addEventListener('touchcancel', () => { if (pin) this.zoomCommit(wrap); pin = null; const bx = pad.querySelector('.drawbox'); if (bx) bx._pinch = false; });
    wrap.addEventListener('click', e => {
      const k = e.target.closest('[data-sc]'); if (!k) return; const a = k.dataset.sc;
      if (a === 'undo') this.undo(-1); if (a === 'redo') this.undo(1); if (a === 'ins') this.insert();
      if (a === 'more') openMenu(k, [{ html: 'Put in notes as an aside', fn: () => this.insert(true) }, ...INK_MODES.map(([v, l, h]) => ({ html: l + '<small>' + h + '</small>', fn: () => { setInkMode(v); this.convert('type'); } })), { html: 'Tidy into a diagram<small>replaces the sketch</small>', fn: () => this.convert('diagram') }, { sep: true },
        { html: 'More room below', fn: () => { this.b.ink.h = (this.b.ink.h || 1300) + SCR_PAGE; this.changed(); this.resized(); pad.scrollTo({ top: pad.scrollHeight, behavior: 'smooth' }); } }, ...Ink.setupItems(this.b.ink, v => { this.b.ink.bg = v; lsSet('nb.inkbg', v); this.changed(); this.resized(); }), { sep: true }, { html: '<span style="color:var(--k-warn)">Clear</span>', fn: () => this.clear() }]);
    });
  },
  clear() {
    if (this.empty()) return; const old = { ink: this.clean(this.b.ink), text: this.text };
    this.b.ink = { w: 1000, h: 1300, bg: this.b.ink.bg || 'grid', strokes: [], shapes: [] }; this.changed(); this.render($('rbody2'));
    toast('Scratch paper cleared', 'Undo', () => { this.b.ink = old.ink; this.text = old.text; this.changed(); if (Panel.scr) this.render($('rbody2')); });
  },
  z: Math.max(0.5, Math.min(4, +(lsGet('nb.scrz') || 1) || 1)),
  // board width: fits the side panel at 100%; full screen keeps the same scale (more of the board visible, not bigger)
  baseW: 0,
  boxW(keep) { if (!keep) this.fill(); const w = (this.b && (this.b.ink._vw || this.b.ink.w)) || 1000; return document.body.classList.contains('scrfull') && this.baseW ? (this.z * this.baseW * w / 1000) + 'px' : (this.z * 100 * w / 1000) + '%'; },
  // a whiteboard has no page edge: the board always reaches at least the edges of the window you're looking through
  fill(zz) {
    const ink = this.b && this.b.ink, pad = document.querySelector('#rbody2 .scrpad'); if (!ink || !pad || !pad.clientWidth) return;
    const cs = getComputedStyle(pad); const pw = pad.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), ph = pad.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    const base = document.body.classList.contains('scrfull') && this.baseW ? this.baseW : pw; const u = (zz || this.z) * base / 1000; if (!(u > 0)) return;
    ink._vw = Math.max(ink.w || 1000, Math.ceil(pw / u)); ink._vh = Math.max(ink.h || 1300, Math.ceil(ph / u));
  },
  resized() { const box = document.querySelector('#rbody2 .scrpad .drawbox'); if (box) box.style.width = this.boxW(); const c = this.b && Ink.ctl[this.b.id]; if (c) c.repaint(); },
  applyZoom(wrap) { const box = wrap.querySelector('.scrpad .drawbox'); if (!box) return; box.style.width = this.boxW(); const c = Ink.ctl[this.b.id]; if (c) Ink.quickScale(c); const l = wrap.querySelector('[data-sz="0"]'); if (l) l.textContent = Math.round(this.z * 100) + '%'; },
  // pinch / trackpad zoom: while the fingers move, the board is only scaled on the graphics card (no relayout, no redraw);
  // when the gesture ends it is laid out at the new size once and redrawn sharp
  gz: null, gzT: 0,
  liveZ() { return this.gz ? this.gz.z : this.z; },
  zoomLive(wrap, z, cx, cy) {
    z = Math.max(0.5, Math.min(4, z)); const pad = wrap.querySelector('.scrpad'), box = pad && pad.querySelector('.drawbox'); if (!box) return;
    let g = this.gz; if (!g) { const ink = this.b.ink, k0 = box.offsetWidth / (ink._vw || ink.w || 1000); this.fill(0.5); box.style.width = this.boxW(true); box.style.height = (ink._vh || ink.h) * k0 + 'px'; // room to zoom all the way out without ever showing an edge (no redraw needed)
      const br = box.getBoundingClientRect(), pr = pad.getBoundingClientRect(), cs = getComputedStyle(pad);
      const pl = parseFloat(cs.paddingLeft) || 0, pt = parseFloat(cs.paddingTop) || 0, prr = parseFloat(cs.paddingRight) || 0, pb = parseFloat(cs.paddingBottom) || 0;
      g = this.gz = { z0: this.z, z, br, p: [cx - br.left, cy - br.top], c: [cx, cy], box, cl: pr.left + pad.clientLeft + pl, ct: pr.top + pad.clientTop + pt, iw: pad.clientWidth - pl - prr, ih: pad.clientHeight - pt - pb }; box.style.transformOrigin = '0 0'; box.style.willChange = 'transform'; }
    g.z = z; g.c = [cx, cy]; const pos = this.gzPos(g); box.style.transform = 'translate(' + (pos[0] - g.br.left) + 'px,' + (pos[1] - g.br.top) + 'px) scale(' + (z / g.z0) + ')';
    const l = wrap.querySelector('[data-sz="0"]'); if (l) l.textContent = Math.round(z * 100) + '%';
  },
  zoomCommit(wrap) {
    clearTimeout(this.gzT); const g = this.gz; if (!g) return; this.gz = null; const box = g.box; const pad = wrap.querySelector('.scrpad');
    box.style.transform = ''; box.style.willChange = ''; if (!pad || !box.isConnected) return;
    const z = Math.max(0.5, Math.min(4, Math.round(g.z * 100) / 100));
    this.z = z; lsSet('nb.scrz', String(z)); this.applyZoom(wrap);
    g.z = z; const pos = this.gzPos(g); const b1 = box.getBoundingClientRect(); pad.scrollLeft += b1.left - pos[0]; pad.scrollTop += b1.top - pos[1];
  },
  // where the board's corner goes for the zoom being shown: under your fingers, but only where scrolling can actually put it
  // (a board smaller than the panel sits centred / at the top) — so letting go never jumps
  gzPos(g) {
    const sc = g.z / g.z0, W = g.br.width * sc, H = g.br.height * sc;
    let L = g.c[0] - g.p[0] * sc, T = g.c[1] - g.p[1] * sc;
    if (W <= g.iw) L = g.cl + (g.iw - W) / 2; else L = Math.min(g.cl, Math.max(g.cl - (W - g.iw), L));
    if (H <= g.ih) T = g.ct; else T = Math.min(g.ct, Math.max(g.ct - (H - g.ih), T));
    return [L, T];
  },
  zoomTo(wrap, z, cx, cy) {
    if (this.gz) this.zoomCommit(wrap);
    z = Math.max(0.5, Math.min(4, Math.round(z * 100) / 100)); if (z === this.z) return;
    const pad = wrap.querySelector('.scrpad'), box = pad.querySelector('.drawbox'); const pr = pad.getBoundingClientRect();
    if (cx == null) { cx = pr.left + pr.width / 2; cy = pr.top + pr.height / 3; }
    const b0 = box.getBoundingClientRect(); const fx = (cx - b0.left) / b0.width, fy = (cy - b0.top) / b0.height;
    this.z = z; lsSet('nb.scrz', String(z)); this.applyZoom(wrap);
    const b1 = box.getBoundingClientRect(); pad.scrollLeft += (b1.left + fx * b1.width) - cx; pad.scrollTop += (b1.top + fy * b1.height) - cy;
  },
  // ✦ Convert: Claude reads the scratch drawing (as a picture)
  async convert(mode) {
    if (this.empty()) { toast('Draw something first'); return; }
    if (this._busy) { toast('Claude is still reading the last one…'); return; } // a double trigger used to insert the text twice
    const sample = await getSample(); if (!sample) { toast('Asking Claude isn’t available in this view.'); return; }
    this._busy = true; const ttl = document.querySelector('.rscr .rhead b'); if (ttl) ttl.textContent = mode === 'type' ? 'Reading your handwriting…' : 'Redrawing…';
    try { await this._convert(sample, mode); } finally { this._busy = false; if (ttl) ttl.textContent = 'Scratch paper'; }
  },
  async _convert(sample, mode) {
    const ink = this.clean(this.b.ink); let maxY = 0;
    for (const st of ink.strokes || []) { const p = sPts(st); for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, p[i]); }
    for (const sh of ink.shapes || []) maxY = Math.max(maxY, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0);
    ink.h = Math.max(160, Math.min(ink.h || 1300, Math.ceil(maxY + 40))); ink.bg = 'plain';
    toast(mode === 'type' ? 'Claude is reading your handwriting…' : 'Claude is redrawing the sketch…');
    try {
      const blob = await Ink.png(ink, 1.4); const m = state.docs.get(state.docId) || {};
      const after0 = selIds().pop() || state.order[state.order.length - 1];
      const ctx = 'Course: ' + (m.course || 'math/statistics') + '. Notes: ' + (m.title || '') + '.' + (mode === 'type' && after0 ? prevBlocksText(after0, 2, true) : '');
      if (mode === 'type') {
        const fix = inkMode();
        const r = await sample('Type up this handwritten scratch work from a student as typed notes, inline math in $...$ (LaTeX). ' + (fix === 'study' ? '' : 'Don\'t solve or continue it. ') + 'Skip drawings.\n' + inkTranscribeRules(fix) + '\n' + ctx + '\n\n' + INK_KINDS + '\n' + BLOCK_SCHEMA + '\nReply with only JSON: {"blocks":[…]}', aiModelOpts(aiModelPref(), { images: [blob] }));
        const tag = { aside: { t: now(), by: 'scratch' } }; let list = null;
        try { const j = parseJSONReply(r.text); if (j && Array.isArray(j.blocks)) list = normBlocks(j.blocks, tag).filter(x => x.type !== 'ink'); } catch (e) {}
        if (!list) { const t = normClaude(String(r.text || '').replace(/^```[a-z]*\s*|\s*```$/g, '').trim()); list = t ? [Object.assign({ type: 'p', text: t }, tag)] : []; } // (an answer that isn't JSON: its text, as before)
        if (!list.length) throw { code: 'empty' }; const nfix = fix ? inkFixCount(list) : 0;
        if (state.editing) stopEdit(); const after = selIds().pop() || state.order[state.order.length - 1]; const made = insertBlocksAfter(after, list, 'typed scratch'); if (made[0]) jumpTo(made[0]);
        toast('Typed it out into your notes' + (nfix ? ' · ' + nfix + ' correction' + (nfix > 1 ? 's' : '') + ' marked ✎' : ''), 'Undo', undo);
      } else {
        const r = await sample('Redraw the diagram in this image as a clean, simple vector diagram (boxes, circles, arrows, labels, axes/curves). Keep the meaning and layout; drop smudges and stray marks. Labels: plain words with math in $...$.\n' + ctx + '\n\n' + DIAGRAM_SCHEMA + '\nReply with only JSON: {"type":"diagram","height":H,"shapes":[…]}', { modelTier: 'default', images: [blob] });
        const d = parseJSONReply(r.text); if (!d || !d.shapes || !d.shapes.length) throw { code: 'empty' };
        const nk = inkFromDiagram(d); nk.bg = this.b.ink.bg || 'grid'; nk.h = Math.max(nk.h || 0, this.b.ink.h || 1300);
        this.b.ink = nk; this.changed(); if (Panel.scr) this.render($('rbody2'));
        toast('Tidied into a diagram — ↶ brings your sketch back');
      }
    } catch (e) { toast(e && e.code && e.code !== 'empty' ? cap1(cvErr(e)) + '.' : 'Claude’s answer didn’t come back in a usable form — try again.'); }
  },
  insert(asAside) {
    if (this.empty()) { toast('Nothing on the scratch paper yet'); return; }
    if (state.editing) stopEdit();
    const list = [];
    if (!this.empty()) {
      const ink = this.clean(this.b.ink); let maxY = 0;
      for (const st of ink.strokes || []) { const p = sPts(st); for (let i = 1; i < p.length; i += 3) maxY = Math.max(maxY, p[i]); }
      for (const sh of ink.shapes || []) maxY = Math.max(maxY, (sh.y || 0) + (sh.h || 0), sh.y1 || 0, sh.y2 || 0);
      ink.h = Math.max(160, Math.min(ink.h || 1300, Math.ceil(maxY + 40))); ink.ih = ink.h;
      list.push({ type: 'ink', ink, cap: '' });
    }
    const t = now(); if (asAside) list.forEach(x => x.aside = { t, by: 'scratch' });
    const after = selIds().pop() || state.order[state.order.length - 1];
    const made = insertBlocksAfter(after, list, 'insert scratch'); if (made[0]) jumpTo(made[0]);
    toast('Inserted into your notes — the scratch paper is unchanged', 'Undo', undo);
  }
};
// Ctrl/⌘ + scroll or pinch over the side panel never zooms the whole page; over the scratch paper it zooms the scratch paper
$('rpanel').addEventListener('wheel', e => { if ((e.ctrlKey || e.metaKey) && !e.defaultPrevented) { e.preventDefault(); const w = e.target.closest && e.target.closest('#rbody2 .scr'); if (w && Panel.scr) { const d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY; Scratch.zoomLive(w, Scratch.liveZ() * Math.exp(-d * 0.0022), e.clientX, e.clientY); clearTimeout(Scratch.gzT); Scratch.gzT = setTimeout(() => Scratch.zoomCommit(w), 160); } } }, { passive: false });
['gesturestart', 'gesturechange'].forEach(t => $('rpanel').addEventListener(t, e => e.preventDefault()));
let overScr = false; $('rpanel').addEventListener('pointerover', e => { overScr = !!(e.target.closest && e.target.closest('#rbody2')); }); $('rpanel').addEventListener('pointerleave', () => { overScr = false; });
document.addEventListener('keydown', e => { // Ctrl/⌘ + − 0 while working on the scratch paper zoom it, not the notes
  if (!(e.ctrlKey || e.metaKey) || e.altKey || !Panel.scr || !/^[=+\-_0]$/.test(e.key)) return;
  const ae = document.activeElement; const inScr = (ae && ae.closest && ae.closest('#rbody2')) || overScr; if (!inScr) return;
  const w = document.querySelector('#rbody2 .scr'); if (!w) return; e.preventDefault(); e.stopImmediatePropagation();
  Scratch.zoomTo(w, e.key === '0' ? 1 : Scratch.z * (e.key === '-' || e.key === '_' ? 0.8 : 1.25));
}, true);

// ---------------------------------------------------------------- side by side: read another note in the right panel
const SideNote = {
  id: null, blocks: null, unsub: null,
  show(id) {
    id = id || this.id || lsGet('nb.side') || ''; if (!state.docs.get(id) || id === state.docId) { const m = state.docs.get(state.docId) || {}; const same = liveDocs().filter(d => d.id !== state.docId && (d.course || '') === (m.course || '')).sort((a, b) => String(b.created || '').localeCompare(String(a.created || ''))); id = (same.find(d => String(d.created || '') < String(m.created || '')) || same[0] || liveDocs().find(d => d.id !== state.docId) || {}).id || ''; }
    if (id !== this.id) { this.stop(); this.id = id; if (id) lsSet('nb.side', id); }
    Panel.open('note');
  },
  stop() { if (this.unsub) { try { this.unsub(); } catch (e) {} this.unsub = null; } this.blocks = null; },
  load() { const id = this.id; this.blocks = null; this.unsub = Store.watchBlocks(id, list => { if (this.id !== id) return; this.blocks = new Map(list.filter(d => d && d.id).map(d => [d.id, d])); if (Panel.tab === 'note') this.render($('rbody')); }); },
  // render the other note read-only, numbered as in its own page
  html() {
    const S = { blocks: state.blocks, order: state.order, nums: state.nums, backlinks: state.backlinks, docId: state.docId, editing: state.editing, view: state.view, sel: state.sel };
    let out = '';
    try {
      state.blocks = this.blocks; state.docId = this.id; state.editing = null; state.view = 'all'; state.sel = new Set(); sortOrder(); computeNums();
      for (const b of ordered()) {
        if ((b.type === 'ink' || b.type === 'page') && b.ink) Ink.ext[b.id] = b;
        const body = b.type === 'page' ? Ink.boxHtml(b, 'view') : viewHtml(b);
        out += '<div class="blk blk-' + b.type + (b.aside ? ' aside' : '') + '" data-sn="' + esc(b.id) + '"><div class="slot"><div class="view">' + body + '</div></div></div>';
      }
    } catch (e) { console.error(e); out += '<p class="hint">Part of this note couldn’t be shown.</p>'; }
    finally { Object.assign(state, S); }
    return out;
  },
  render(host) {
    const docs = liveDocs().filter(d => d.id !== state.docId).sort((a, b) => String(a.course || '').localeCompare(String(b.course || '')) || String(a.created || '').localeCompare(String(b.created || '')));
    let opts = '', cur = null; for (const d of docs) { if ((d.course || '') !== cur) { if (cur !== null) opts += '</optgroup>'; cur = d.course || ''; opts += '<optgroup label="' + esc(cur || 'No course') + '">'; } opts += '<option value="' + esc(d.id) + '"' + (d.id === this.id ? ' selected' : '') + '>' + esc(d.title || 'Untitled') + '</option>'; } if (cur !== null) opts += '</optgroup>';
    const top = '<div class="snbar"><select class="snpick" aria-label="Note to show">' + (this.id ? '' : '<option value="">Choose a note…</option>') + opts + '</select><button class="btn" data-snx="swap" title="Swap: edit this one in the main view, and show the current note here">⇄ Swap</button></div>';
    if (!this.id) { host.innerHTML = top + '<p class="hint" style="padding:12px">Pick a note to read next to this one.</p>'; this.wire(host); return; }
    if (!this.blocks) { host.innerHTML = top + '<p class="hint" style="padding:12px">Opening…</p>'; this.wire(host); if (!this.unsub) this.load(); return; }
    const sc = host.querySelector('.snpage'); const keep = sc && sc.dataset.id === this.id ? sc.scrollTop : 0;
    const m = state.docs.get(this.id) || {};
    host.innerHTML = top + '<div class="snpage" data-id="' + esc(this.id) + '"><div class="paper sn"><h1 class="sntitle">' + esc(m.title || 'Untitled') + '</h1><div class="snblocks">' + this.html() + '</div></div></div>';
    host.querySelectorAll('.snblocks .drawbox[data-ink]').forEach(bx => { const b = this.blocks.get(bx.dataset.ink); if (b && b.ink) Ink.paint(bx, b.ink); });
    host.querySelectorAll('.snblocks iframe').forEach(f => { const blk = f.closest('[data-sn]'); const b = blk && this.blocks.get(blk.dataset.sn); if (b && b.type === 'widget' && b.html) f.srcdoc = widgetDoc(b.html, b.id); });
    const ns = host.querySelector('.snpage'); if (keep) ns.scrollTop = keep;
    this.wire(host);
  },
  wire(host) {
    const pick = host.querySelector('.snpick'); if (pick) pick.onchange = () => { this.stop(); this.id = pick.value; lsSet('nb.side', this.id); this.render(host); };
    const sw = host.querySelector('[data-snx="swap"]'); if (sw) sw.onclick = () => { const other = this.id, mine = state.docId; if (!other) return; this.stop(); this.id = mine; lsSet('nb.side', mine); openDoc(other); setTimeout(() => { if (Panel.tab === 'note') this.render($('rbody')); }, 50); };
    const pg = host.querySelector('.snpage'); if (pg) pg.onclick = e => { const a = e.target.closest('a.ref[data-ref]'); if (!a) return; e.preventDefault(); e.stopPropagation(); const t = pg.querySelector('[data-sn="' + CSS.escape(a.dataset.ref) + '"]'); if (t) { t.scrollIntoView({ block: 'center', behavior: 'smooth' }); t.classList.add('snflash'); setTimeout(() => t.classList.remove('snflash'), 1200); } };
  }
};

// ---------------------------------------------------------------- PDFs: js/pdf.js (reader, marks, comments, questions) and js/pdf-to-notes.js
const { Ann, pdfjsReady, Panel, pageMarks, Books } = window.NBPdf({
  esc, now, uid, plainData, isMac, lsGet, lsSet, cap1, fmtAgo,
  Store, BLOB, setSave,
  toast, openMenu, modal, copyText,
  state, ordered, sortOrder, insertBlocksAfter, storeImage, renderAll, stopEdit, clearSel, selIds, undo, jumpTo, openDoc, isInkDoc, courseNames, renderSide, SideReads, sideReadingMenu, convertReading: (r, again) => convertReading(r, again), makeOutline, makePdf,
  textHtml, inlineHtml, viewHtml, markMath, normClaude, richSelText,
  cmtDrafts, pendingReps, cmtCard, keepFocus, cmtInlineSync, repOf, keepHighlights, fitCmtUI, layoutCmts, paintCmtHl,
  Ask, getSample, blockPlain, docContextNear, ctxClean, chatBlocks,
  Ink, INK_CUR, Scratch, SideNote
});
const { convertReading } = window.NBPdfToNotes({
  esc, now, uid, lsGet, lsSet, cap1,
  Store, BLOB,
  toast, modal,
  state, openDoc, trashDoc, liveDocs, renderSide, newBlock, insertBlocksAfter, sortOrder, renderBlock, renderAll, change,
  getSample, aiModelOpts, aiModelPicker, aiModelRead, BLOCK_SCHEMA, parseJSONReply, normBlocks, joinSpecs, noImgErr, SAMPLE_STOP, cvErr,
  pdfjsReady, Panel
});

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
    case 'code': { const lang = LST[b.lang || '']; out = '\\begin{lstlisting}' + (lang ? '[language=' + lang + ']' : '') + '\n' + String(b.text || '').replace(/[‘’′]/g, "'").replace(/[“”″]/g, '"').replace(/–/g, '-').replace(/—/g, '--').replace(/\u00a0/g, ' ').replace(/[^\x09\x0a\x20-\x7e]/g, '?') + '\n\\end{lstlisting}'; break; }
    case 'table': { const rows = rowsOf(b); if (!rows.some(r => r.some(c => c))) break; const nc = Math.max(...rows.map(r => r.length)); const row = r => r.concat(Array(nc - r.length).fill('')).map(c => inl(c, ctx)).join(' & ') + ' \\\\';
      out = '\\begin{center}\\begin{tabular}{' + 'l'.repeat(nc) + '}\\toprule\n' + row(rows[0]) + '\\midrule\n' + rows.slice(1).map(row).join('\n') + '\n\\bottomrule\\end{tabular}\\end{center}'; break; }
    case 'page': if (Ink.has(b.ink)) out = '\\begin{center}\\includegraphics[width=\\linewidth]{images/' + b.id + '.png}\\end{center}\\clearpage'; break;
    case 'image': case 'ink': {
      const has = b.type === 'ink' ? Ink.has(b.ink) : b.img && (b.img.asset || b.img.data); if (!has) break;
      if (b.type === 'ink' && (b.ink.shapes || []).length) { out = '\\begin{center}\\phantomsection' + L + '\n' + Ink.tikz(b.ink, (t) => inl(t, ctx)) + '\\\\[4pt]\n{\\small\\textbf{' + (n.label || 'Figure') + '.} ' + inl(b.ink.cap || '', ctx) + '}\n\\end{center}'; break; }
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
  if (opt.comments !== false) for (const c of (b.comments || [])) if (!c.resolved && c.text) out += '\n\\begin{nbcomment}{' + (c.who === 'claude' ? 'Claude' : 'My note') + '}' + (c.quote ? '\\textit{``' + c.quote.replace(/[\\{}$&%#_^~]/g, k => ({ '\\': '\\textbackslash{}', '^': '\\^{}', '~': '\\~{}' })[k] || '\\' + k) + "''} --- " : '') + C.noteToLatex(c.text, ctx) + (c.replies || []).map(r => '\\par\\textbf{' + (r.who === 'claude' ? 'Claude' : 'Me') + ':} ' + C.noteToLatex(r.text, ctx)).join('') + '\\end{nbcomment}';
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
const TEX_UNI = { '✓': '\\ensuremath{\\checkmark}', '✔': '\\ensuremath{\\checkmark}', '✗': '\\ensuremath{\\times}', '✘': '\\ensuremath{\\times}', '★': '\\ensuremath{\\bigstar}', '☆': '\\ensuremath{\\star}', '□': '\\ensuremath{\\square}', '☐': '\\ensuremath{\\square}', '■': '\\ensuremath{\\blacksquare}', '•': '\\textbullet{}', '●': '\\textbullet{}', '✦': '\\ensuremath{\\star}', '\u200b': '', '\ufe0f': '' };
function texUni(body) {
  const l = [...new Set(body.match(/[^\x00-\x7f\u00a0-\u017f\u2013\u2014\u2018-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/gu) || [])];
  return l.length ? '\\ifdefined\\DeclareUnicodeCharacter' + l.map(c => '\\DeclareUnicodeCharacter{' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0') + '}{' + (TEX_UNI[c] != null ? TEX_UNI[c] : '?') + '}').join('') + '\\fi\n' : '';
}
function docLatex(opt) {
  opt = opt || {};
  const m = state.docs.get(state.docId) || {};
  computeNums();
  state.minH = Math.min(4, ...ordered().filter(b => /^h[123]$/.test(b.type)).map(b => +b.type[1]));
  const T = m.tex && m.tex.pre ? m.tex : null;
  let body = '';
  // an imported chunk of LaTeX is reused exactly only if none of its blocks changed; otherwise every block of it is written fresh
  const exact = new Set(); { const L = ordered(); let ch = []; const fl = () => { if (ch.length && ch.every(b => b.texSig === texSigOf(b))) ch.forEach(b => exact.add(b.id)); ch = []; };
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
  if (T) return T.pre.replace(/\s+$/, '') + '\n' + texCompat(T.pre, body, opt) + texUni(body) + '\n\\begin{document}\n\n' + body + (T.post ? T.post + '\n\n' : '') + '\\end{document}\n';
  let t = TEX_PRE + (opt.plain ? texPlainDefs() : '') + texUni((m.title || '') + (m.course || '') + body) + '\\title{' + inl(m.title || 'Notes', texCtx()) + '}\\author{' + inl(m.course || '', texCtx()) + '}\\date{' + new Date(m.updated || Date.now()).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) + '}\n\\begin{document}\n\\maketitle\n\n';
  return t + body + '\\end{document}\n';
}
// → true once the file is saved (or handed to the browser's download); false if it was declined or failed
async function saveFile(name, data) {
  let dl = null; try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) {}
  if (dl) { try { await dl.save({ filename: name, data }); toast('Saved ' + name); return true; } catch (e) { if (e && e.code === 'declined') return false; } }
  // no download service here (or it failed): the browser's own download
  try { const blob = data instanceof Blob ? data : new Blob([data]); const u = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = u; a.download = name; a.rel = 'noopener'; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('Downloading ' + name); return true; }
  catch (e) { toast(/\.zip$/i.test(name) ? 'Couldn’t save the file here — use Copy LaTeX instead.' : /\.pdf$/i.test(name) ? 'Couldn’t save the PDF here.' : 'Couldn’t save the file.'); return false; }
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
    const subs = await Promise.all(['blocks', 'inkx', 'chat', 'study'].map(sub => col('docs/' + id + '/' + sub).then(r => [sub, r])));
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
  const ids = [...new Set((JSON.stringify(docs).match(/"[0-9a-f]{32}"/g) || []).map(x => x.slice(1, -1)))];
  const info = {};
  if (Store.assets && Store.assets.list) { try { const L = await Store.assets.list(); for (const a of (L && L.assets) || []) info[a.id] = { size: a.sizeBytes, type: a.contentType }; } catch (e) {} }
  const known = ids.filter(id => info[id]);
  const all = known.reduce((a, id) => a + info[id].size, 0), pdf = known.filter(id => info[id].type === 'application/pdf').reduce((a, id) => a + info[id].size, 0);
  const sized = known.length === ids.length && ids.length > 0;
  say(pl(notes, 'note') + ', ' + pl(ids.length, 'picture') + ' and PDFs' + (sized ? ' (' + MB(all) + ')' : '') + '. What should the backup include?');
  const parts = (n) => Math.max(1, Math.ceil(n / PART));
  ch.innerHTML = '<button class="btn go" data-bk="all" style="text-align:left;padding:8px 12px">Everything<br><small style="opacity:.85">notes, handwriting, pictures and course PDFs' + (sized ? ' · ' + MB(all) + (parts(all) > 1 ? ' in about ' + parts(all) + ' .zip files' : '') : ' · big notebooks are saved as several .zip files') + '</small></button>' +
    '<button class="btn" data-bk="nopdf" style="text-align:left;padding:8px 12px">Without the PDFs<br><small class="hint">notes, handwriting and pictures' + (sized ? ' · ' + MB(all - pdf) : '') + ' — quicker; add the readings again later</small></button>';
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
    if (!dl) return saveFile(name, blob);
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
  if (saved.length) ch.innerHTML = '<div class="hint">' + saved.map(esc).join('<br>') + '</div><div class="hint" style="margin-top:4px">To open them on the website: <b>⋯ › Settings › Restore from a file</b>, and pick ' + (saved.length > 1 ? '<b>all ' + saved.length + ' files at once</b>' : 'this file') + '.</div>';
  const c = m.querySelector('[data-x="cancel"]'); c.textContent = 'Close'; c.removeAttribute('data-x'); c.onclick = () => m.remove();
}
window.__nbBackupFile = backupNotebookFile;
async function exportZip(opt) {
  const zip = new JSZip(); const ext = {};
  for (const b of ordered()) {
    try {
      if (b.type === 'image' && b.img && (b.img.asset || b.img.data)) { const blob = await (await fetch(imgSrc(b.img))).blob(); ext[b.id] = blob.type === 'image/jpeg' ? '.jpg' : '.png'; zip.file('images/' + b.id + ext[b.id], blob); }
      if (b.type === 'ink' && Ink.has(b.ink) && !(b.ink.shapes || []).length) { zip.file('images/' + b.id + '.png', await Ink.png(b.ink, 2)); ext[b.id] = '.png'; }
      if (b.type === 'page' && Ink.has(b.ink)) { zip.file('images/' + b.id + '.png', await Ink.png(b.ink, 2, { keepBg: true })); }
    } catch (e) {}
  }
  const m = state.docs.get(state.docId) || {};
  zip.file('notes.tex', docLatex(Object.assign({ ext }, opt || {})));
  zip.file('notebook.json', JSON.stringify({ meta: clone(m), blocks: ordered().map(b => clone(b)) }, null, 1));
  zip.file('README.txt', 'Compile notes.tex with pdflatex (twice, for references) — e.g. upload the whole folder to Overleaf.\n');
  const blob = await zip.generateAsync({ type: 'blob' });
  const o = opt || {}; await saveFile(((m.title || 'notes').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'notes') + '_latex' + (o.plain ? '_handin' : o.noAsides ? '_clean' : '') + '.zip', blob);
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
  if (isInkDoc()) return [{ html: 'PDF', fn: () => exportInkPdf() }];
  const plainTex = { plain: true, noAsides: true, comments: false, marks: false };
  return [{ html: 'PDF', fn: () => exportNotesPdfDialog() }, { sep: 1 },
    { html: 'LaTeX files<small>.zip</small>', fn: () => exportZip() }, { html: 'LaTeX, no asides or comments<small>.zip</small>', fn: () => exportZip({ noAsides: true, comments: false, marks: false }) }, { html: 'Copy LaTeX', fn: () => copyText(docLatex({}), 'LaTeX copied. Paste it into Overleaf.') },
    { head: 'To hand in' }, { html: 'Plain LaTeX files<small>.zip</small>', fn: () => exportZip(plainTex) }, { html: 'Copy plain LaTeX', fn: () => copyText(docLatex(plainTex), 'LaTeX copied. Paste it into Overleaf.') }];
}
// what the page shows: a filter, comments, and whether new blocks are asides
function showItems() {
  const res = cmtCount(true), hid = document.body.classList.contains('nocmts');
  return Object.entries(VIEWS).map(([k, l]) => ({ html: l, on: state.view === k, fn: () => setView(k) }))
    .concat([{ sep: 1 }, { html: 'Comments', on: !hid, fn: () => setCmtsHidden(!hid) }], res || state.showResolved ? [{ html: 'Resolved comments' + (res ? '<small>' + res + '</small>' : ''), on: !!state.showResolved, fn: () => { state.showResolved = !state.showResolved; renderAll(); } }] : [],
      [{ sep: 1 }, { html: 'Write new blocks as asides', on: !!state.asideMode, fn: toggleAsideMode }]);
}
function moreItems() {
  const typed = !isInkDoc() && !document.body.classList.contains('pdfpage'), web = window.__web, drive = Drive.mcp && !(Drive.mcp.hidden && Drive.mcp.hidden());
  return (typed ? [{ row: () => '<button data-r="undo">Undo</button><button data-r="redo">Redo</button>', act: k => format(k) },
    { row: () => '<span>Zoom</span><button data-r="-" aria-label="Zoom out">−</button><button data-r="0" title="Back to 100%" class="zl">' + Math.round(TZ.z * 100) + '%</button><button data-r="+" aria-label="Zoom in">+</button>', act: k => { if (k === '0') TZ.set(1); else TZ.step(k === '+' ? 1 : -1); } },
    { html: 'Find and replace<small class="key">' + KEY + 'F</small>', fn: openFind }, { html: 'Show', sub: showItems }] : [])
    .concat([{ html: 'Open another note beside', on: Panel.tab === 'note' || undefined, fn: () => { if (Panel.tab === 'note') Panel.close(); else SideNote.show(); } }, { html: 'Scratch paper', on: Panel.scr ? true : undefined, fn: () => Panel.toggle('scratch') }, { sep: 1 }],
      typed ? [{ html: 'Claude tools', sub: noteToolItems }] : [], [{ html: 'Export', sub: exportItems }, { html: 'Version history', fn: openVersions }, { sep: 1 }],
      drive ? [{ html: 'Google Drive backup', fn: () => Drive.menu() }] : [],
      web ? [{ html: 'Settings', fn: () => web.settings() }] : [{ html: 'Back up everything<small>.zip</small>', fn: backupNotebookFile }, { html: 'Claude model<small>' + esc(chosenModelLabel()) + '</small>', fn: openModelChoice }],
      [{ html: 'Help<small class="key">?</small>', fn: () => toggleHelp(true) }]);
}
$('barMore').addEventListener('mousedown', e => e.preventDefault());
$('barMore').onclick = () => openMenu($('barMore'), moreItems());
// phone / small iPad: the notes drawer sits over a dim backdrop; a tap on it only closes the drawer (it doesn't reach the page underneath)
{ const side = $('side'), dim = document.createElement('div'); dim.className = 'sidedim'; dim.setAttribute('aria-hidden', 'true'); side.after(dim);
  const shut = e => { e.preventDefault(); e.stopPropagation(); if (!side.classList.contains('open') && !dim.classList.contains('hold')) return; side.classList.remove('open'); dim.classList.add('hold'); clearTimeout(dim._t); dim._t = setTimeout(() => dim.classList.remove('hold'), 450); };
  dim.addEventListener('pointerdown', shut); dim.addEventListener('touchstart', shut, { passive: false }); dim.addEventListener('mousedown', shut); dim.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); });
  side.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-sread]')) side.classList.remove('open'); }, true); }
// ---------------------------------------------------------------- help
function renderHelp() {
  const M = isMac ? '⌘' : 'Ctrl+';
  const ex = ['sum_(i=1)^n x_i', 'int_0^oo e^(-x) dx', 'lim_(n -> oo) a_n', 'x_i, x^(n+1), x_ij^2', '(a + b)/2, sqrt(n)', 'x >= 0, a != b', 'sqrt(n) (bar(X) - mu)/sigma', 'X ~ N(mu, sigma^2)', 'X_n ->^d Z', 'E[X | Y], Var(X), Cov(X, Y)', 'x in A, A union B, RR', '[[1, 2], [3, 4]]', 'cases(1 & x >= 0, 0 & x < 0)', '\\frac{a}{b} + hat(theta) "if" n > 1'];
  const T = (rows) => '<table>' + rows.map(r => '<tr><td>' + esc(r[0]) + '</td><td>' + r[1] + '</td></tr>').join('') + '</table>';
  $('help').innerHTML = '<div style="display:flex;align-items:center"><h2>Help</h2><span class="grow"></span>' + (starterNote() ? '<button class="lnk" id="helpStart">Open “Start here”</button>' : '') + '<a class="lnk" href="guide.html" target="_blank" rel="noopener" style="margin:0 14px">User guide</a><button class="ib" id="helpClose" aria-label="Close">✕</button></div>' +
    '<h3>Keys</h3>' + T([[M + 'J', 'ask about the selected words, the block you’re in, or the note'], [M + 'Z / ' + M + SHIFT + 'Z', 'undo / redo (text inside a block, or whole-block changes outside)'], [M + 'F', 'find & replace (' + M + 'G / ' + M + SHIFT + 'G next / previous)'], [M + '/', 'in code: comment / uncomment the line or the selected lines (also on selected code blocks); elsewhere this help'], ['? · ' + M + '/', 'this help'], [M + 'A', 'select all blocks (press twice inside a block)'], ['Shift-click / ' + M + 'click', 'select several blocks'], ['⌫ · ' + M + 'C · ' + M + 'X · ' + M + 'V · ' + M + 'D', 'delete · copy · cut · paste · duplicate selected blocks'], [M + '↵', 'new block below'], [M + 'B / I / U', 'bold / italic / underline'], [M + SHIFT + 'H', 'highlight'], [M + SHIFT + 'K', 'mark (to-do, double-check, ask, try it, important, possible error)'], [M + SHIFT + 'M', 'comment'], [M + ';', 'symbols & stats shortcuts'], [ALT + '↑ / ' + ALT + '↓', 'move block(s)'], [M + '\\', 'show or hide the notes list'], ['Right-click a block', 'block menu']].map(r => [r[0], esc(r[1])])) +
    '<h3>After the lecture</h3><p><b>Recall</b>, at the top, is a short sheet of the note in your own words. <b>Marks</b> (' + M + SHIFT + 'K) keep to-dos, questions for your teacher and things to double-check; they are listed on the left, next to the outline. To keep what you add later apart from the lecture, turn on <b>⋯ › Show › Write new blocks as asides</b>; the same menu hides asides or shows only the results.</p>' +
    '<h3>Handwritten notes</h3><p>The arrow next to <b>New note</b> makes a note of paper pages for a pen. A new page appears as you reach the bottom. <b>Convert to typed notes</b> makes a typed copy and leaves the handwriting untouched.</p>' +
    '<h3>Readings</h3><p><b>Reading</b> keeps each course’s PDFs next to your notes. Select text to highlight it, comment on it, quote it into your notes or ask about it.</p>' +
    '<details><summary>Typing math and text, in detail</summary>' +
    '<h3>Editing</h3><p>Click any block and type right there — you always see the rendered version. Plain text — paragraphs with inline math, lists, $$ display math — is one block, so you can select and copy across paragraphs freely; <b>Enter</b> starts a new paragraph, ' + M + '↵ a new block, and headings, boxes, numbered equations, pictures and tables are their own blocks. Bold, italic, highlight, code: select words and type <b>*</b> <b>_</b> <b>=</b> <b>`</b>. <b>Ctrl/⌘ .</b> and <b>Ctrl/⌘ ,</b> turn superscript and subscript on and off. <b>Esc</b> leaves the block (it stays selected); <b>Enter</b> edits it again.</p>' +
    '<h3>Math</h3><p><b>$</b> starts a formula and <b>$</b>, <b>Esc</b>, <b>Enter</b> or an arrow key ends it; <b>$$</b> makes a displayed one. (<b>mk</b> and <b>dm</b> then Tab do the same.) Write LaTeX, the short forms below, or both in one formula; the finished math shows above as you type. Click a formula, or arrow into it, to edit it.</p>' +
    '<p>Your words stay words. Only notation such as <b>x_i</b>, <b>n >= 30</b> or <b>P(X > 3) = 1/2</b> becomes a formula by itself, and <b>Backspace</b> right after puts back what you typed. Phrases such as “sum from i=1 to n of x_i” are offered: <b>Tab</b> takes the offer, typing on ignores it. Switch both off at the bottom of the symbols palette (' + M + ';). Amounts like $5 stay as they are. Select words and type <b>$</b> to make them a formula.</p>' + T(ex.map(x => [x, inlineHtml('$' + C.FX + x + '$')])) +
    '<h3>Start a block with…</h3>' + T([['def:  thm:  prop:  lem:  cor:', 'Definition / Theorem / … box'], ['pf:', 'Proof (title “of Theorem 3” links it)'], ['ex:  rmk:  intu:  motiv:  warn:  exercise:', 'Example, Remark, Intuition, Motivation, Watch out, Exercise (thm. def. pf. work with a full stop too; Backspace right after undoes it)'], ['fix:', 'Correction (something in lecture was wrong)'], ['ask:', 'Question for your teacher'], ['#  ##  ###', 'Headings'], ['$$ and a space', 'Numbered equation'], ['|', 'Table'], ['draw:', 'Drawing: pen, boxes, circles, arrows, text boxes (double-click to type in a shape; hold the pen still to snap a stroke to a shape)'], ['```python', 'Code'], ['---', 'Divider'], ['[todo] [check] [ask] [try] [star] [error]', 'add a mark'], ['/', 'menu of every block type']].map(r => [r[0], esc(r[1])])) +
    '</details>' +
    '<h3>Referring back</h3><p>Just write <b>“by Theorem 3”</b>, <b>“Def 2”</b>, <b>“eq (1)”</b> or <b>“§2”</b> — when you leave the block it becomes a live link that follows renumbering. Or type <b>@</b> and pick. Hover a link to see an arrow to it.</p>' +
    '<h3>Inside text</h3>' + T([['*bold*  _italic_  __underline__', '<b>bold</b> <i>italic</i> <u>underline</u>'], ['==highlight==  =={g}green==', '<mark class="hl hl-yellow">highlight</mark> <mark class="hl hl-green">green</mark>'], ['??why??', '<span class="ask">why</span> question for teacher'], ['`code`', '<code>code</code>'], ['- item / 1. item', 'lists (Enter continues, Tab indents)']]);
  $('helpClose').onclick = () => { $('help').hidden = true; };
  if ($('helpStart')) $('helpStart').onclick = () => { const m = starterNote(); toggleHelp(false); if (m.trashed) restoreDoc(m.id); openDoc(m.id); };
}
function starterNote() { return [...state.docs.values()].find(d => d.starter); }
function toggleHelp(show) { const h = $('help'); if (show == null) show = h.hidden; if (show) renderHelp(); h.hidden = !show; }
// a click on “Keep writing”, or on the empty page under the last block, carries on writing there
function writeAtEnd() { const z = state.order[state.order.length - 1], b = z && state.blocks.get(z); if (b && b.type === 'p' && !(b.text || '').trim()) startEdit(z); else insertAfter(z || null, 'p'); }
$('addEnd').addEventListener('mousedown', e => e.preventDefault());
$('addEnd').onclick = writeAtEnd;
$('scroll').addEventListener('click', e => { if (e.target !== $('paper') && e.target !== $('blocks') && e.target !== $('sheet') && e.target !== $('scroll')) return; if (isInkDoc() || state.sel.size || !state.loadedDoc || state.view !== 'all' || document.body.matches('.recallmode,.pdfpage') || !getSelection().isCollapsed) return; const z = $('addEnd').hidden ? $('blocks').lastElementChild : $('addEnd'); if (z && e.clientY > z.getBoundingClientRect().bottom) writeAtEnd(); });
// drag the left edge of the right panel to resize it (width remembered per browser)
(function () {
  const body = document.querySelector('.body'), g = $('rgrip'); if (!g || !body) return;
  const maxW = () => Math.max(320, window.innerWidth - (body.classList.contains('sidehidden') ? 0 : 260) - 380);
  const setW = (w, save) => { if (!w) { body.style.removeProperty('--rpw'); if (save) lsSet('nb.rpw', ''); }
    else { w = Math.round(Math.max(300, Math.min(maxW(), w))); body.style.setProperty('--rpw', w + 'px'); if (save) lsSet('nb.rpw', w); } };
  const saved = +(lsGet('nb.rpw') || 0); if (saved) setW(saved);
  let drag = null;
  g.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); g.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, w: $('rpanel').getBoundingClientRect().width }; g.classList.add('on'); document.body.classList.add('rpdrag'); });
  g.addEventListener('pointermove', e => { if (!drag) return; setW(drag.w + (drag.x - e.clientX)); });
  const end = () => { if (!drag) return; drag = null; g.classList.remove('on'); document.body.classList.remove('rpdrag');
    const v = body.style.getPropertyValue('--rpw'); if (v) lsSet('nb.rpw', parseInt(v)); setTimeout(layoutCmts, 50); };
  g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  g.addEventListener('dblclick', () => { setW(0, true); setTimeout(layoutCmts, 50); });
  window.addEventListener('resize', () => { const v = parseInt(body.style.getPropertyValue('--rpw')); if (v && v > maxW()) setW(v); });
})();
let rzT; window.addEventListener('resize', () => { clearTimeout(rzT); rzT = setTimeout(layoutCmts, 120); });
window.addEventListener('hashchange', () => { const m = location.hash.match(/^#b-(.+)$/); if (m) jumpTo(m[1]); });
window.addEventListener('beforeunload', e => { Store.flushAll(); if (Store.mode === 'local' && !Store.full) { Store.persist(); Store.flush(); } if (Store.unsaved() && (Store.mode === 'db' || Store.full)) { e.preventDefault(); e.returnValue = ''; return ''; } });

// ================================================================ study tools (Nov 25): visuals with a confusion loop,
// extras folded away, Claude's comment answers as folds. From the Format Lab results: the plain spine and a visual that changes when she
// points at what confuses her worked best; long text answers and generated asides piling up in the reading flow did not.
const SC_END = '</scr' + 'ipt>';
const OPUS = (effort, extra) => Object.assign({ model: 'claude-opus-5-5', modelTier: 'complex', effort }, extra || {});
function madeByOf(r, asked) {
  const names = { 'claude-opus-5-5': 'Claude Opus 5.5', 'claude-sonnet-5-5': 'Claude Sonnet 5.5', 'claude-haiku-5-5': 'Claude Haiku 5.5', 'claude-opus-5': 'Claude Opus 5' };
  const tiers = { complex: 'the most capable model available', default: 'the standard model', quick: 'the fast model' };
  if (r && r.modelApplied) return (names[r.modelApplied] || r.modelApplied) + (asked && asked.effort ? ', ' + asked.effort + ' effort' : '');
  return tiers[(r && r.modelTierApplied) || (asked && asked.modelTier) || 'default'] || 'Claude';
}
const looksLikePage = (h) => /<(html|body|canvas|svg|script|div|main|section)\b/i.test(String(h || ''));
const cleanHTML = (t) => { let s = String(t || '').trim(); const m = s.match(/```(?:html)?\s*([\s\S]*?)```/i); if (m && looksLikePage(m[1])) s = m[1].trim(); const i = s.search(/<!doctype|<html/i); return i > 0 ? s.slice(i) : s; };
const looksCut = (h) => !/<\/html>\s*$/i.test(String(h || '').trim()) && !/<\/body>\s*$/i.test(String(h || '').trim());
const STUDY_ERR = {
  not_html: 'Claude answered with plain text instead of a web page.',
  not_granted: 'Claude isn’t allowed on this page. You can allow it from the artifact’s Permissions menu.',
  rate_limited: 'Too many requests for now. Try again in a little while.',
  refused: 'Claude declined this request. Try rewording it.',
  prompt_too_large: 'This is too long to send at once.',
  invalid_json: 'The answer came back in an unexpected shape. Try again.',
  empty_completion: 'Claude ran out of time before it finished writing. Try again; if it keeps happening, try a faster model.'
};
const studyErr = (e) => (e && e.webMsg) || (e && STUDY_ERR[e.code]) || (e && e.code ? sampleErr(e) : 'Something went wrong talking to Claude. Try again.');

// ---- storage: docs/<note>/study/<key> (the Recall sheet, visuals and their versions; 'spine' and 'explain' from before Recall)
const StudyDB = {
  mem: {}, cache: {},
  path(d, k) { return 'docs/' + d + '/study/' + k; },
  busy(d, k) { const w = 'study:' + d + ':' + k; return !!(Store.pending[w] || Store.failed[w]); },
  async get(d, k) {
    const c = d + '/' + k;
    if (Store.mode === 'db') { if (c in this.cache && this.busy(d, k)) return clone(this.cache[c]); // (a write still on its way is what counts)
      try { const x = await Store.db.doc(this.path(d, k)).get(); return x.exists ? plainData(x) : null; } catch (e) { return c in this.cache ? clone(this.cache[c]) : null; } }
    const L = Store.local && Store.local.docs[d]; if (L && L.study && L.study[k]) return clone(L.study[k]);
    return this.mem[c] ? clone(this.mem[c]) : null;
  },
  async all(d) { // every key of a note
    if (Store.mode !== 'db') { const L = Store.local && Store.local.docs[d]; return clone((L && L.study) || {}); }
    const out = {}; try { for (const x of (await Store.db.collection('docs/' + d + '/study').get()).docs) out[x.id] = plainData(x); } catch (e) {}
    for (const c of Object.keys(this.cache)) { const k = c.slice(d.length + 1); if (c.startsWith(d + '/') && this.busy(d, k)) out[k] = clone(this.cache[c]); }
    return out;
  },
  put(d, k, v) {
    this.cache[d + '/' + k] = clone(v);
    if (Store.mode === 'db') Store.write('study:' + d + ':' + k, () => Store.db.doc(this.path(d, k)).set(clone(v)));
    else { const L = Store.local && Store.local.docs[d]; if (L) { L.study = L.study || {}; L.study[k] = clone(v); Store.persist(); } else this.mem[d + '/' + k] = clone(v); }
    Drive.mark(d);
  },
  // changes made in another tab or on another device: cb(key, value)
  watch(d, cb) {
    if (Store.mode !== 'db') return () => {};
    return Store.db.collection('docs/' + d + '/study').onSnapshot(s => { for (const x of s.docs) if (!this.busy(d, x.id)) cb(x.id, plainData(x)); }, () => {});
  }
};

// ---- what every generated page gets: error/blank/height reports, a check that catches wrong numbers (console.assert),
// pointing at a spot, narration through this page's voice, and KaTeX when it writes \( … \)
const VIS_GUARD = '<script>(function(){var n=0;function send(m){if(n++<8)parent.postMessage({type:"frame-error",msg:String(m).slice(0,400)},"*");}' +
  'addEventListener("error",function(e){var t=e.target;if(t&&t!==window&&(t.src||t.href)){send("Could not load "+(t.src||t.href));return;}send((e.message||"Script error")+(e.lineno?" (line "+e.lineno+")":""));},true);' +
  'addEventListener("unhandledrejection",function(e){var r=e.reason;if(r&&/not spoken/.test(r.message||""))return;send("Unhandled promise rejection: "+((r&&r.message)||r));});' +
  'var ca=console.assert;console.assert=function(c){if(!c){send("A built-in check of a number failed: "+[].slice.call(arguments,1).join(" "));}try{ca.apply(console,arguments);}catch(e){}};' +
  'var lh=0;function sz(){var b=document.body,d=document.documentElement;var h=Math.max(b?b.scrollHeight:0,b?b.offsetHeight:0,d.offsetHeight);if(Math.abs(h-lh)>3){lh=h;parent.postMessage({type:"frame-size",h:Math.ceil(h)},"*");}}' +
  'addEventListener("load",function(){sz();setTimeout(sz,500);setTimeout(sz,1500);try{new ResizeObserver(function(){setTimeout(sz,40)}).observe(document.documentElement);}catch(e){}});' +
  'addEventListener("load",function(){setTimeout(function(){var b=document.body;var t=b?((b.innerText||"")+"").trim().length:0;var v=document.querySelectorAll("canvas,svg,img").length;parent.postMessage({type:"frame-loaded",textLen:t,visuals:v},"*");},1200);});})();' + SC_END;
const VIS_BRIDGE = '<script>(function(){var n=0,w={};addEventListener("message",function(e){var d=e.data;if(d&&d.type==="narrate-done"&&w[d.id]){w[d.id](d.ok);delete w[d.id];}});' +
  'function post(m){parent.postMessage(m,"*");}' +
  'window.claudeNarrate={speak:function(t){var id=++n;return new Promise(function(res,rej){w[id]=function(ok){ok?res():rej(new Error("not spoken"));};post({type:"narrate",op:"speak",id:id,text:String(t).slice(0,2000)});});},' +
  'stop:function(){post({type:"narrate",op:"stop"});},pause:function(){post({type:"narrate",op:"pause"});},resume:function(){post({type:"narrate",op:"resume"});}};})();' + SC_END;
const VIS_PICKER = '<script>(function(){var on=false,last=null;' +
  'function txt(el){return ((el.innerText||el.textContent||"")+"").trim().replace(/\\s+/g," ").slice(0,200);}' +
  'function off(){on=false;document.documentElement.style.cursor="";if(last){last.style.outline=last._o||"";last=null;}}' +
  'addEventListener("message",function(e){if(e.data&&e.data.type==="pick"){if(e.data.on){on=true;document.documentElement.style.cursor="crosshair";}else off();}});' +
  'addEventListener("keydown",function(e){if(on&&e.key==="Escape"){off();parent.postMessage({type:"pick-cancel"},"*");}},true);' +
  'document.addEventListener("mouseover",function(e){if(!on)return;if(last)last.style.outline=last._o||"";last=e.target;last._o=last.style.outline;last.style.outline="2px solid #C2410C";},true);' +
  'document.addEventListener("click",function(e){if(!on)return;e.preventDefault();e.stopPropagation();var el=e.target,r=el.getBoundingClientRect();' +
  'var d={tag:el.tagName.toLowerCase(),text:txt(el)};if(el.tagName==="CANVAS"||el.tagName==="svg"||(el.closest&&el.closest("svg"))){d.x=Math.round(100*(e.clientX-r.left)/Math.max(1,r.width));d.y=Math.round(100*(e.clientY-r.top)/Math.max(1,r.height));}' +
  'd.screen=((document.body.innerText||"")+"").replace(/\\s+/g," ").slice(0,1500);off();parent.postMessage({type:"picked",spot:d},"*");},true);})();' + SC_END;
// KaTeX's stylesheet as text, for pages drawn inside sandboxed frames (loaded once; font addresses made absolute)
let _katexCss = '';
fetch('css/katex.css').then(r => r.ok ? r.text() : '').then(t => { const i = t.indexOf('body{counter-reset:katexEqnNo'); _katexCss = (i > 0 ? t.slice(0, i) : t).replace(/url\(\.\.\/fonts\//g, 'url(' + new URL('fonts/', location.href).href); }).catch(() => {});
function frameKatexCss() { return _katexCss; }
function visInject(html) {
  const math = /\\\(|\\\[/.test(String(html || ''));
  return VIS_GUARD + VIS_BRIDGE + VIS_PICKER + (math ? '<style>' + frameKatexCss() + '</style><script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/katex.min.js">' + SC_END +
    '<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.9/contrib/auto-render.min.js">' + SC_END +
    '<script>window.renderMath=function(el){try{renderMathInElement(el||document.body,{delimiters:[{left:"\\\\[",right:"\\\\]",display:true},{left:"\\\\(",right:"\\\\)",display:false}],throwOnError:false})}catch(e){}};document.addEventListener("DOMContentLoaded",function(){window.renderMath()});' + SC_END : '<script>window.renderMath=function(){};' + SC_END);
}
function frameOf(src) { for (const f of document.querySelectorAll('iframe')) if (f.contentWindow === src) return f; return null; }

// ---- narration: pages inside frames can't speak; they ask this page, which has the voice
let _ttsP = null, ttsWarned = false;
const getTTS = () => _ttsP || (_ttsP = (async () => { try { return window.claude && window.claude.use ? await window.claude.use('tts') : null; } catch (e) { return null; } })());
window.addEventListener('message', async (e) => {
  const d = e.data; if (!d || d.type !== 'narrate') return;
  if (!frameOf(e.source)) return;
  const reply = (id, ok) => { try { e.source.postMessage({ type: 'narrate-done', id, ok }, '*'); } catch (er) {} };
  const t = await getTTS();
  if (!t) { if (d.op === 'speak') { reply(d.id, false); if (!ttsWarned) { ttsWarned = true; toast('Narration isn’t available in this browser or app.'); } } return; }
  try {
    if (d.op === 'speak') t.speak(String(d.text || '').slice(0, 2000)).then(() => reply(d.id, true), () => reply(d.id, false));
    else if (d.op === 'stop') t.stop(); else if (d.op === 'pause') t.pause(); else if (d.op === 'resume') t.resume();
  } catch (er) { if (d.op === 'speak') reply(d.id, false); }
});
// reports from generated pages: problems (→ "Fix it"), height (frames grow to their content), and the spot she pointed at
window.addEventListener('message', (e) => {
  const d = e.data; if (!d || !/^(frame-error|frame-loaded|frame-size|picked|pick-cancel)$/.test(d.type)) return;
  const fr = frameOf(e.source); if (!fr) return;
  const v = fr._vis;
  if (d.type === 'frame-size') {
    if (fr.dataset.wid) return; // interactive blocks size themselves (nbWidgetH)
    const k = fr._szn = (fr._szn || 0) + 1; if (k > 14) return; // a page that grows with its own frame would never settle
    const h = Math.max(260, Math.min(2400, Number(d.h) || 0)); if (Math.abs((fr._h || 0) - h) > 4) { fr._h = h; fr.style.height = h + 'px'; }
    return;
  }
  if (!v) { if (d.type !== 'picked') (fr._early = fr._early || []).push(d); return; } // reports that came before the loop was ready
  if (d.type === 'frame-error') v.problem(d.msg);
  else if (d.type === 'frame-loaded') { if (d.textLen < 5 && !d.visuals) v.problem('The page rendered nothing visible.'); }
  else if (d.type === 'picked' && d.spot) v.picked(d.spot);
  else if (d.type === 'pick-cancel') v.setPick(false);
});

const VIS_RULES = '\n\nDesign rules (from what confused this student before):\n' +
  '- One new element per step.\n' +
  '- Every step visibly linked to the previous one: mark the same location in both, and show how one step leads to the next.\n' +
  '- Say what each curve or object is, with a label on the figure itself, before asking her to look at it. Axes have ticks and names.\n' +
  '- Short captions (one or two sentences). Put the reasoning on the figure as labels and numbers, not paragraphs.\n' +
  '- Animation: every step starts exactly where the last one ended, with no jumps. Show the caption first, hold still about a second, then move (ease in-out, 400 to 900 ms). A "Stop after each step" checkbox, on by default, pauses at the start of each step, and the play button then reads "Next step".\n' +
  '- Narration: a "Narrate" checkbox, off by default. Each step has a short spoken text played with window.claudeNarrate.speak(text), which returns a promise that resolves when it has been spoken; a step does not end until its narration has finished. Pause calls window.claudeNarrate.pause(), Play calls .resume(), moving to another step calls .stop(). If speak rejects, carry on silently.\n' +
  '- Controls: play/pause, previous/next step, numbered step buttons, Space and arrow keys; respect prefers-reduced-motion.\n' +
  '- Numbers: compute every number from the real formulas in the notes, never type it in. For each number a caption or label states, add console.assert(Math.abs(computed - stated) <= tolerance, "what is checked") so a wrong number is caught.\n' +
  '- Colour: 5 or 6 CSS custom properties on :root with a prefers-color-scheme dark override and an explicit body background. One accent for the correct object, a clearly different colour (also dashed) for the wrong or naive one, muted neutrals for context.\n' +
  '- Canvas: scale by devicePixelRatio, size it before drawing, redraw on resize.\n' +
  '- Before you answer, mentally run the code: every variable defined, nothing overlapping at 400px width.';
const VIS_FORMAT = '\n\nRules for your reply: ONE complete HTML document only, starting with <!doctype html>. No prose before or after it, no code fences. Inline CSS and vanilla JavaScript; scripts may load only from https://cdnjs.cloudflare.com, pinned to an exact version; no fonts or stylesheets from anywhere. Math in HTML text: LaTeX between \\( and \\) inline, \\[ and \\] for display (KaTeX renders it; after inserting new text with math, call window.renderMath(element)). On canvas write math in Unicode (∇, σ², xₜ, λ). Keep the whole document under about 25 KB: compute curves in a few small functions instead of writing out data. Fit 100% of the width; the frame grows to the page\'s height, so never use 100vh layouts, and keep it under about 720px tall. Never use alert, confirm or prompt. Use the notes\' own symbols and real formulas; no made-up data.';

// ---- the player every new visual runs in (the same one as the hand-built Lecture 16 visuals): Claude writes only the
// animation's own code between the NBVIS markers, so a high-effort call has a small page to write
const VIS_ENGINE = "// ---- shared player: steps with captions, stop after each step, narration that sets the pace, scrubber, keys\nconst $ = (id) => document.getElementById(id);\nconst css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();\nlet _tts = window.claudeNarrate || null;\nfunction fitCanvas(cv) {\n  const r = cv.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;\n  cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));\n  const ctx = cv.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); return { ctx, w: r.width, h: r.height };\n}\nconst npdf = (x, m, v) => Math.exp(-(x - m) * (x - m) / (2 * v)) / Math.sqrt(2 * Math.PI * v);\n// an axis box: X/Y maps, grid, ticks, a label in the corner\nfunction axes(ctx, box, o) {\n  const { x, y, w, h } = box, pl = o.pl || 34, pb = 22, pr = 10, pt = 10;\n  const X = (v) => x + pl + (v - o.x0) / (o.x1 - o.x0) * (w - pl - pr);\n  const Y = (v) => y + pt + (1 - (v - o.y0) / (o.y1 - o.y0)) * (h - pt - pb);\n  ctx.save(); ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;\n  ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace'; ctx.textBaseline = 'middle';\n  ctx.strokeStyle = css('--grid'); ctx.lineWidth = 1; ctx.fillStyle = css('--muted');\n  for (const xv of o.xticks || []) { ctx.beginPath(); ctx.moveTo(X(xv), Y(o.y0)); ctx.lineTo(X(xv), Y(o.y1)); ctx.stroke(); ctx.textAlign = 'center'; ctx.fillText(String(xv).replace('-', '−'), X(xv), Y(o.y0) + 12); }\n  for (const yv of o.yticks || []) { ctx.beginPath(); ctx.moveTo(X(o.x0), Y(yv)); ctx.lineTo(X(o.x1), Y(yv)); ctx.stroke(); ctx.textAlign = 'right'; ctx.fillText(String(yv).replace('-', '−'), X(o.x0) - 5, Y(yv)); }\n  ctx.strokeStyle = css('--axis'); const y0 = Math.max(o.y0, Math.min(o.y1, 0)); ctx.beginPath(); ctx.moveTo(X(o.x0), Y(y0)); ctx.lineTo(X(o.x1), Y(y0)); ctx.stroke();\n  if (o.label) { ctx.fillStyle = css('--ink'); ctx.textAlign = 'left'; ctx.font = '600 12px system-ui, -apple-system, sans-serif'; ctx.fillText(o.label, X(o.x0) + 6, y + pt + 6); }\n  if (o.xname) { ctx.fillStyle = css('--muted'); ctx.textAlign = 'right'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText(o.xname, X(o.x1), Y(o.y0) - 9); }\n  ctx.restore();\n  return { X, Y, o };\n}\nfunction curve(ctx, P, f, st) {\n  const o = P.o, N = 300; ctx.save(); ctx.globalAlpha = st.alpha == null ? 1 : st.alpha;\n  const x0 = st.from == null ? o.x0 : st.from, x1 = st.to == null ? o.x1 : st.to;\n  const pts = []; for (let i = 0; i <= N; i++) { const xv = x0 + (x1 - x0) * i / N; pts.push([P.X(xv), P.Y(Math.max(o.y0, Math.min(o.y1, f(xv))))]); }\n  if (st.fill) { ctx.fillStyle = st.fill; ctx.beginPath(); ctx.moveTo(pts[0][0], P.Y(Math.max(o.y0, 0))); for (const p of pts) ctx.lineTo(p[0], p[1]); ctx.lineTo(pts[N][0], P.Y(Math.max(o.y0, 0))); ctx.closePath(); ctx.fill(); }\n  if (st.color) { ctx.strokeStyle = st.color; ctx.lineWidth = st.width || 2; ctx.setLineDash(st.dash || []); ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); }\n  ctx.restore();\n}\nfunction tag(ctx, txt, x, y, color, align, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.font = '600 12.5px system-ui, -apple-system, sans-serif'; ctx.fillStyle = color; ctx.textAlign = align || 'center'; ctx.textBaseline = 'middle'; ctx.fillText(txt, x, y); ctx.restore(); }\nfunction dot(ctx, x, y, r, color, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.restore(); }\nfunction vguide(ctx, x, y0, y1, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.strokeStyle = css('--muted'); ctx.setLineDash([2, 4]); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); ctx.restore(); }\nfunction line(ctx, x0, y0, x1, y1, color, width, dash, alpha) { ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.strokeStyle = color; ctx.lineWidth = width || 2; ctx.setLineDash(dash || []); ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); ctx.restore(); }\nfunction arrow(ctx, x0, y0, x1, y1, color, alpha) { line(ctx, x0, y0, x1, y1, color, 1.8, [], alpha); const a = Math.atan2(y1 - y0, x1 - x0); ctx.save(); ctx.globalAlpha = alpha == null ? 1 : alpha; ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1 - 9 * Math.cos(a - 0.4), y1 - 9 * Math.sin(a - 0.4)); ctx.lineTo(x1 - 9 * Math.cos(a + 0.4), y1 - 9 * Math.sin(a + 0.4)); ctx.closePath(); ctx.fill(); ctx.restore(); }\nconst lerp = (a, b, u) => a + (b - a) * u;\n\nfunction player(SCENES, DRAW) {\n  const LEAD = 1.2, HOLD = 0.8;\n  const STARTS = []; { let a = 0; for (const s of SCENES) { STARTS.push(a); a += s.d; } }\n  const TOTAL = SCENES.reduce((a, s) => a + s.d, 0);\n  const A = {\n    t: 0, playing: false, raf: 0, last: 0, speed: 1, narrate: false, scene: -1, stopEach: true, sayTok: 0,\n    mount(el) {\n      el.innerHTML =\n        '<canvas id=\"anC\" class=\"cv an-cv\" aria-label=\"Animated explainer\"><\/canvas>' +\n        '<p class=\"cap\" id=\"anCap\" aria-live=\"polite\"><\/p>' +\n        '<div class=\"anctl\"><button type=\"button\" class=\"btn go\" id=\"anPlay\">Play<\/button>' +\n        '<button type=\"button\" class=\"btn sm\" id=\"anPrev\" aria-label=\"Previous step\">◀<\/button><button type=\"button\" class=\"btn sm\" id=\"anNext\" aria-label=\"Next step\">▶<\/button>' +\n        '<input type=\"range\" id=\"anScrub\" min=\"0\" max=\"' + TOTAL * 1000 + '\" step=\"10\" value=\"0\" aria-label=\"Position in the animation\">' +\n        '<select id=\"anSpeed\" aria-label=\"Speed\"><option value=\"0.5\">0.5×<\/option><option value=\"1\" selected>1×<\/option><option value=\"1.5\">1.5×<\/option><\/select><\/div>' +\n        '<div class=\"anctl\"><label class=\"chk\"><input type=\"checkbox\" id=\"anStop\" checked> Stop after each step<\/label><label class=\"chk\"><input type=\"checkbox\" id=\"anNar\"> Narrate<\/label><span class=\"hint\">Space plays and pauses; ← → move between steps.<\/span><\/div>' +\n        '<div class=\"dots\" id=\"anDots\">' + SCENES.map((s, i) => '<button type=\"button\" data-i=\"' + i + '\" aria-label=\"Step ' + (i + 1) + '\">' + (i + 1) + '<\/button>').join('') + '<\/div>';\n      $('anPlay').onclick = () => this.playing ? this.pause() : this.play();\n      $('anPrev').onclick = () => this.jump(Math.max(0, this.sceneAt(this.t).i - 1));\n      $('anNext').onclick = () => this.jump(Math.min(SCENES.length - 1, this.sceneAt(this.t).i + 1));\n      $('anScrub').oninput = (e) => { this.hush(); this.t = +e.target.value / 1000; this.pause(); this.draw(); };\n      $('anSpeed').onchange = (e) => { this.speed = +e.target.value; };\n      $('anStop').onchange = (e) => { this.stopEach = e.target.checked; };\n      $('anDots').onclick = (e) => { const b = e.target.closest('button'); if (b) this.jump(+b.dataset.i); };\n      $('anNar').onchange = (e) => { this.narrate = e.target.checked && !!_tts; if (this.narrate) this.say(this.sceneAt(this.t).i); else this.hush(); };\n      if (!_tts) $('anNar').closest('label').hidden = true;\n      document.addEventListener('keydown', (e) => {\n        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName || '') && e.target.type !== 'range' && e.target.type !== 'checkbox') return;\n        if (e.key === ' ') { e.preventDefault(); this.playing ? this.pause() : this.play(); }\n        else if (e.key === 'ArrowRight') { e.preventDefault(); $('anNext').click(); }\n        else if (e.key === 'ArrowLeft') { e.preventDefault(); $('anPrev').click(); }\n      });\n      new ResizeObserver(() => this.draw()).observe(el);\n      if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.draw());\n      this.draw();\n    },\n    say(i) {\n      if (!this.narrate || !_tts) { this.speaking = false; return; }\n      const tok = ++this.sayTok; this.speaking = true; this.speechPaused = false; this.spokenScene = i;\n      const done = () => { if (tok === this.sayTok) this.speaking = false; };\n      _tts.speak(SCENES[i].say).then(done, done);\n    },\n    hush() { this.sayTok++; this.speaking = false; this.speechPaused = false; if (_tts && this.narrate) { try { _tts.stop(); } catch (e) {} } },\n    sceneAt(t) {\n      for (let i = SCENES.length - 1; i >= 0; i--) if (t >= STARTS[i] - 1e-9) { const s = SCENES[i], local = t - STARTS[i]; return { i, p: Math.min(1, Math.max(0, (local - LEAD) / Math.max(0.1, s.d - LEAD - HOLD))) }; }\n      return { i: 0, p: 0 };\n    },\n    jump(i) { this.hush(); if (this.playing) this.pause(); this.t = STARTS[i]; this.scene = -1; this.draw(); },\n    play() {\n      if (this.t >= TOTAL - 0.01) this.t = 0;\n      const startScene = this.sceneAt(this.t).i;\n      this.playing = true; $('anPlay').textContent = 'Pause'; this.last = performance.now();\n      if (this.narrate && _tts && this.speechPaused && this.spokenScene === startScene) { try { _tts.resume(); } catch (e) {} this.speechPaused = false; } else this.say(startScene);\n      const step = (now) => {\n        if (!this.playing) return;\n        const before = this.sceneAt(this.t).i;\n        let nt = Math.min(TOTAL, this.t + (now - this.last) / 1000 * this.speed); this.last = now;\n        const end = before + 1 < SCENES.length ? STARTS[before + 1] : TOTAL;\n        if (this.speaking && nt >= end - 0.02) nt = end - 0.02; // a step does not end until its narration has finished\n        this.t = nt;\n        const after = this.sceneAt(this.t).i;\n        if (after !== before && this.stopEach) { this.t = STARTS[after]; this.pause(true); this.draw(); return; }\n        this.draw();\n        if (this.t >= TOTAL - 0.021 && !this.speaking) { this.t = TOTAL; this.draw(); this.pause(); return; }\n        this.raf = requestAnimationFrame(step);\n      };\n      this.raf = requestAnimationFrame(step);\n    },\n    pause(atBoundary) {\n      if (!atBoundary && this.playing && this.speaking && _tts) { try { _tts.pause(); this.speechPaused = true; } catch (e) {} }\n      this.playing = false; cancelAnimationFrame(this.raf);\n      const b = $('anPlay'); if (b) b.textContent = atBoundary ? 'Next step' : (this.t >= TOTAL - 0.01 ? 'Replay' : 'Play');\n    },\n    draw() {\n      const cv = $('anC'); if (!cv) return;\n      const { i, p } = this.sceneAt(this.t);\n      if (i !== this.scene) {\n        this.scene = i; $('anCap').textContent = 'Step ' + (i + 1) + ' of ' + SCENES.length + ' · ' + SCENES[i].cap;\n        $('anDots').querySelectorAll('button').forEach((b, k) => b.setAttribute('aria-current', String(k === i)));\n        if (this.playing) this.say(i);\n      }\n      $('anScrub').value = Math.round(this.t * 1000);\n      const ease = (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;\n      const G = fitCanvas(cv); G.ctx.clearRect(0, 0, G.w, G.h);\n      DRAW(G.ctx, G, SCENES[i].at(ease(p)), i);\n    }\n  };\n  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) A.speed = 1.5;\n  return A;\n}\n";
const VIS_HEAD = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{TITLE}<\/title>\n<style>\n:root { --paper:#FFFFFF; --ink:#1B2430; --muted:#5C6773; --line:#D9DEE4; --line-2:#E8ECF0; --accent:#2F5D8A; --accent-ink:#FFFFFF;\n  --target:#2F5D8A; --naive:#C2410C; --base-line:#9AA4AF; --base-fill:rgba(120,132,146,.16); --grid:#EEF1F4; --axis:#C9D0D8; --cand:#7A3E9D; }\n@media (prefers-color-scheme: dark) { :root { --paper:#171C23; --ink:#E4E9EF; --muted:#9AA6B2; --line:#2B333D; --line-2:#232A33; --accent:#86AEDB; --accent-ink:#0F1318;\n  --target:#86AEDB; --naive:#F08A5D; --base-line:#6B7683; --base-fill:rgba(140,152,166,.16); --grid:#20262E; --axis:#39424D; --cand:#C99BE6; color-scheme: dark; } }\n* { box-sizing: border-box; }\nbody { margin: 0; padding: 14px 16px 18px; background: var(--paper); color: var(--ink); font: 15px/1.5 system-ui, -apple-system, \"Segoe UI\", sans-serif; }\nh1 { font-size: 18px; margin: 0 0 2px; text-wrap: balance; }\n.sub { color: var(--muted); font-size: 13.5px; margin: 0 0 10px; }\n.cv { display: block; width: 100%; }\n.an-cv { height: min(78vw, 470px); border: 1px solid var(--line-2); border-radius: 8px; }\n.cap { min-height: 3em; margin: 10px 0 6px; font-size: 16px; font-family: Georgia, \"Iowan Old Style\", serif; }\n.anctl { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin-top: 6px; }\n.anctl input[type=\"range\"] { flex: 1 1 160px; min-width: 0; accent-color: var(--accent); }\n.anctl select { border: 1px solid var(--line); border-radius: 7px; padding: 4px 6px; background: var(--paper); color: var(--ink); }\n.btn { border: 1px solid var(--line); background: var(--paper); color: var(--ink); border-radius: 7px; padding: 7px 13px; cursor: pointer; font: inherit; font-weight: 500; }\n.btn.go { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }\n.btn.sm { padding: 4px 10px; font-size: 13px; }\nlabel.chk { display: inline-flex; gap: 6px; align-items: center; font-size: 14px; cursor: pointer; }\n.hint { color: var(--muted); font-size: 13px; }\n.dots { display: flex; gap: 6px; margin-top: 10px; flex-wrap: wrap; }\n.dots button { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--line); background: var(--paper); color: var(--ink); cursor: pointer; font: 500 13px ui-monospace, monospace; }\n.dots button[aria-current=\"true\"] { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }\n:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }\n";
const escTxt = (s) => String(s == null ? '' : s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const jsSafe = (s) => String(s || '').replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
function visPage(title, sub, body) {
  return VIS_HEAD.replace('{TITLE}', escTxt(title)) + '</style></head><body>\n<h1>' + escTxt(title) + '</h1>\n<p class="sub">' + escTxt(sub) + (sub ? ' ' : '') + 'Press Play; it stops after each step.</p>\n<div id="root"></div>\n<script>\n(function(){\n\'use strict\';\n' + VIS_ENGINE + '\n/*NBVIS-BODY*/\n' + jsSafe(body) + '\n/*NBVIS-END*/\nplayer(SCENES, DRAW).mount($(\'root\'));\n})();\n</' + 'script>\n</body></html>\n';
}
function visBody(html) { const m = String(html || '').match(/\/\*NBVIS-BODY\*\/\n?([\s\S]*?)\n?\/\*NBVIS-END\*\//); return m ? m[1] : null; }
function visRewrap(html, body) { return String(html).replace(/(\/\*NBVIS-BODY\*\/\n?)[\s\S]*?(\n?\/\*NBVIS-END\*\/)/, (m, a, b) => a + jsSafe(body) + b); }
function cleanJS(t) { let s = String(t || '').trim(); const m = s.match(/```(?:js|javascript)?\s*([\s\S]*?)```/i); if (m) s = m[1].trim(); s = s.replace(/^\s*<script[^>]*>|<\/script>\s*$/gi, ''); return s.trim(); }
STUDY_ERR.not_js = 'Claude’s answer wasn’t the animation code.';
const VIS_API = '\n\nThe page around your code is already written: a canvas about 470px tall at full width, the caption line, the controls (play/pause, previous/next, scrubber, numbered steps, Space and arrow keys), "Stop after each step" (on by default) and narration (each step\'s "say" is spoken, and a step does not end until it has been). You write ONLY the JavaScript that defines the model, SCENES and DRAW.\n' +
  'Define: const SCENES = [{ d: seconds (5 to 8), cap: caption, 1 or 2 sentences, Unicode math (∇, σ², xₜ, q*), no LaTeX, no braces, say: the spoken text in plain words without symbols, at: (u) => state }]. u runs 0 → 1 (already eased) while the step plays; state is a plain object of numbers. Continuity: SCENES[i].at(0) must equal SCENES[i - 1].at(1) for every key; a new element fades in by letting its alpha go 0 → 1.\n' +
  'Define: function DRAW(ctx, G, S, i) draws state S on the canvas (already cleared; G.w × G.h CSS pixels; i = step index).\n' +
  'Helpers you can call: npdf(x, mean, variance); lerp(a, b, u); css(\'--name\') for colours: --target (the correct object, solid), --naive (the wrong or naive one, draw it dashed), --cand (a third object), --base-line and --base-fill (context), --ink and --muted (text), --grid, --axis; P = axes(ctx, {x, y, w, h}, {x0, x1, y0, y1, xticks, yticks, label, xname, alpha}) draws a grid with ticks and returns {X, Y} maps from data to pixels; curve(ctx, P, f, {color, width, dash, fill, alpha, from, to}); line(ctx, x0, y0, x1, y1, color, width, dash, alpha); arrow(ctx, x0, y0, x1, y1, color, alpha); dot(ctx, x, y, r, color, alpha); tag(ctx, text, x, y, color, align, alpha) for a label on the figure; vguide(ctx, x, y0, y1, alpha) for a dotted line linking the same place in two panels.\n' +
  'Label every curve and object on the figure, next to it; nothing may overlap at 400px width. For every number a caption or label states, compute it in code and add console.assert(Math.abs(computed - stated) <= tolerance, "what is checked"). Keep the code under about 10 KB.';
const VIS_PLAN_HEAD = 'You are planning ONE animated explainer, in the style of a 3Blue1Brown video, of a single core idea from a graduate student\'s lecture notes. A second step will write the code from your plan, so make the plan complete and exact. She will refine the result by pointing at what confuses her.\n' +
  'Choose the smallest concrete example from the notes (or the simplest one consistent with them) in which every quantity has a closed form or a cheap computation. Plan 4 to 7 steps: one new element per step, each starting exactly where the last ended. Decide the canvas layout (for example: top panel densities over x, bottom panel the score against m) and keep the same location marked in both panels.\n' +
  'Reply with only JSON: {"title": the question the animation answers, under 60 characters, "sub": one sentence giving the setting (distributions, parameters), "model": the formulas the code must compute, in Unicode, "layout": the panels, their axes and ranges, "steps": [{"adds": the one new element, "cap": the caption (1 or 2 sentences, Unicode math, no LaTeX), "say": the spoken text in plain words, "state": what is on screen at the end of the step and what moves during it, "numbers": [{"what": …, "value": number, "how": the formula}]}]}. Compute every value yourself and check it twice.';
const VIS_CODE_HEAD = 'Write the code for an animated explainer, in the style of a 3Blue1Brown video, of one core idea from a graduate student\'s lecture notes.' + VIS_API + '\nReply with ONLY the JavaScript: no HTML, no <script> tags, no code fences, no prose.';

const DECK_ENGINE = "// ---- deck-style figure: a layout check, and (for animated ones) a player that builds the figure up step by step\n(function () {\n  'use strict';\n  const svg = document.querySelector('#fig svg'); if (!svg) return;\n  const report = (m) => { try { parent.postMessage({ type: 'frame-error', msg: String(m).slice(0, 400) }, '*'); } catch (e) {} };\n  const hidden = (el) => { for (let x = el; x && x !== svg; x = x.parentNode) if (x.style && x.style.visibility === 'hidden') return true; return false; };\n  // labels that overlap each other or run off the figure are reported, so a new figure is fixed once automatically\n  function layoutCheck() {\n    const S = svg.getBoundingClientRect(); if (!S.width) return;\n    const T = [...svg.querySelectorAll('text')].filter(t => t.textContent.trim() && !t.closest('defs,[data-out],[data-flow]') && !hidden(t))\n      .map(t => ({ t, r: t.getBoundingClientRect(), s: t.textContent.trim().slice(0, 40) })).filter(x => x.r.width > 0);\n    const out = [], tol = 2;\n    for (const x of T) {\n      if (x.r.left < S.left - tol) out.push('“' + x.s + '” runs past the left edge of the figure');\n      else if (x.r.right > S.right + tol) out.push('“' + x.s + '” runs past the right edge of the figure');\n      if (x.r.top < S.top - tol || x.r.bottom > S.bottom + tol) out.push('“' + x.s + '” is cut off at the ' + (x.r.top < S.top - tol ? 'top' : 'bottom') + ' of the figure');\n    }\n    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {\n      const a = T[i].r, b = T[j].r; const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);\n      if (w > 1 && h > 1 && w * h > 0.2 * Math.min(a.width * a.height, b.width * b.height)) out.push('labels “' + T[i].s + '” and “' + T[j].s + '” overlap');\n    }\n    if (out.length) report('Layout: ' + out.slice(0, 4).join('; ') + (out.length > 4 ? ' (and ' + (out.length - 4) + ' more)' : '') + '. Move or shorten those labels.');\n  }\n  const ready = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();\n  const ctl = document.getElementById('ctl'), cap = document.getElementById('cap');\n  let STEPS = []; const se = document.getElementById('nbsteps');\n  if (se) { try { STEPS = JSON.parse(se.textContent); if (!Array.isArray(STEPS)) STEPS = []; } catch (e) { report('The list of steps (nbsteps) is not valid JSON: ' + e.message); } }\n  const stepOf = (e) => +e.getAttribute('data-step') || 0, outOf = (e) => +e.getAttribute('data-out') || 0;\n  const N = Math.max(STEPS.length, 0, ...[...svg.querySelectorAll('[data-step]')].map(stepOf));\n  if (!ctl || !N) { ready.then(() => setTimeout(layoutCheck, 250)); if (ctl) ctl.remove(); if (cap) cap.remove(); return; } // a still figure\n  if (STEPS.length && STEPS.length !== N) report('The figure has ' + N + ' steps (data-step) but nbsteps lists ' + STEPS.length + ' captions.');\n  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;\n  const tts = window.claudeNarrate || null;\n  let cur = N, fresh = true, playing = false, token = 0, stopEach = true, narrate = false;\n  const wait = (ms) => new Promise(r => setTimeout(r, ms));\n  const pathOf = (m) => { const id = m.getAttribute('data-flow'); let p = null; try { p = svg.querySelector('#' + CSS.escape(id)); } catch (e) {} return p && p.getTotalLength ? p : null; };\n  const baseOf = (m) => { if (m.dataset.base == null) m.dataset.base = m.getAttribute('transform') || ''; return m.dataset.base; };\n  for (const m of svg.querySelectorAll('[data-flow]')) if (!pathOf(m)) report('data-flow=\"' + m.getAttribute('data-flow') + '\" names no <path> with that id.');\n  for (const t of svg.querySelectorAll('[data-count]')) t.dataset.final = t.textContent;\n  function visibleAt(e, k) { const s = stepOf(e), o = outOf(e); return (!s || s <= k) && (!o || k < o); }\n  function paint(k) { // the figure as it stands at the end of step k, with nothing moving\n    for (const e of svg.querySelectorAll('[data-step],[data-out]')) e.style.visibility = visibleAt(e, k) ? '' : 'hidden';\n    for (const m of svg.querySelectorAll('[data-flow]')) {\n      const p = pathOf(m), base = baseOf(m); if (!p) continue;\n      if (stepOf(m) && stepOf(m) <= k) {\n        if (m.getAttribute('data-flow-end') === 'hide') m.style.visibility = 'hidden';\n        else { const a = p.getPointAtLength(0), z = p.getPointAtLength(p.getTotalLength()); m.setAttribute('transform', 'translate(' + (z.x - a.x).toFixed(2) + ' ' + (z.y - a.y).toFixed(2) + ') ' + base); }\n      } else m.setAttribute('transform', base);\n    }\n    for (const t of svg.querySelectorAll('[data-count]')) t.textContent = t.dataset.final;\n    for (const a of svg.getAnimations ? svg.getAnimations({ subtree: true }) : []) a.finish();\n  }\n  function countUp(t, delay, my) {\n    const v = parseFloat(t.getAttribute('data-count')); if (!isFinite(v)) return; const dp = +t.getAttribute('data-dp') || 0, fin = t.dataset.final;\n    const re = /[−-]?\\d+(?:[.,]\\d+)?/; if (!re.test(fin)) return; const t0 = performance.now() + delay;\n    const fr = (now) => { if (my !== token) { t.textContent = fin; return; } const u = Math.min(1, Math.max(0, (now - t0) / 700)); t.textContent = u >= 1 ? fin : fin.replace(re, (v * (1 - Math.pow(1 - u, 3))).toFixed(dp).replace('-', '−')); if (u < 1) requestAnimationFrame(fr); };\n    t.textContent = fin.replace(re, (0).toFixed(dp)); requestAnimationFrame(fr);\n  }\n  function flow(m, p, dur, delay, my) {\n    const L = p.getTotalLength(), a = p.getPointAtLength(0), base = baseOf(m), t0 = performance.now() + delay;\n    m.style.visibility = ''; m.setAttribute('transform', base);\n    const fr = (now) => {\n      if (my !== token) return; let u = Math.min(1, Math.max(0, (now - t0) / dur)); u = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;\n      const q = p.getPointAtLength(u * L); m.setAttribute('transform', 'translate(' + (q.x - a.x).toFixed(2) + ' ' + (q.y - a.y).toFixed(2) + ') ' + base);\n      if (now - t0 < dur) requestAnimationFrame(fr); else if (m.getAttribute('data-flow-end') === 'hide') m.style.visibility = 'hidden';\n    };\n    requestAnimationFrame(fr);\n  }\n  // step k arrives: its parts rise in one after another, values travel along their paths, numbers count up; returns how long that takes\n  function enter(k, my) {\n    const sel = '[data-step=\"' + k + '\"]';\n    const parts = [...svg.querySelectorAll(sel)].filter(e => !e.hasAttribute('data-flow') && !(e.parentElement && e.parentElement.closest(sel)));\n    parts.sort((x, y) => (+x.getAttribute('data-i') || 0) - (+y.getAttribute('data-i') || 0));\n    let end = 0;\n    parts.forEach((e, j) => {\n      const d = (e.hasAttribute('data-i') ? +e.getAttribute('data-i') : j) * 160; end = Math.max(end, d + 520);\n      try { e.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 520, delay: d, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' }); } catch (er) {}\n      for (const t of e.matches('[data-count]') ? [e] : e.querySelectorAll('[data-count]')) countUp(t, d + 150, my);\n    });\n    for (const m of svg.querySelectorAll('[data-flow]' + sel)) {\n      const p = pathOf(m); if (!p) continue; const dur = (+m.getAttribute('data-dur') || 1.4) * 1000, d = (+m.getAttribute('data-i') || 0) * 160 + 350;\n      flow(m, p, dur, d, my); end = Math.max(end, d + dur);\n    }\n    return end;\n  }\n  // ---- controls\n  ctl.innerHTML = '<button class=\"go\" data-k=\"play\"><\/button><button data-k=\"prev\" aria-label=\"Previous step\">‹<\/button><button data-k=\"next\" aria-label=\"Next step\">›<\/button>' +\n    '<span class=\"dots\">' + Array.from({ length: N }, (_, i) => '<button data-k=\"dot\" data-n=\"' + (i + 1) + '\" aria-label=\"Step ' + (i + 1) + '\">' + (i + 1) + '<\/button>').join('') + '<button data-k=\"all\" title=\"The whole figure\">All<\/button><\/span><span class=\"grow\"><\/span>' +\n    '<label><input type=\"checkbox\" data-k=\"stop\" checked> Stop after each step<\/label>' + (tts ? '<label><input type=\"checkbox\" data-k=\"narr\"> Narrate<\/label>' : '');\n  const btn = ctl.querySelector('[data-k=\"play\"]');\n  function upd() {\n    btn.textContent = playing ? '❚❚ Pause' : fresh ? '▶ Build it up' : cur >= N ? '↺ Play again' : stopEach ? 'Next step ▶' : '▶ Play';\n    ctl.querySelectorAll('[data-k=\"dot\"]').forEach(b => b.setAttribute('aria-current', String(!fresh && +b.dataset.n === cur)));\n    const all = ctl.querySelector('[data-k=\"all\"]'); if (all) all.setAttribute('aria-current', String(fresh));\n    const s = STEPS[cur - 1] || {};\n    cap.innerHTML = fresh ? '<b>The whole picture.<\/b> Press ▶ to build it up one step at a time.' : '<b>' + cur + ' / ' + N + '<\/b> ' + esc(s.cap || '');\n  }\n  function esc(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }\n  function hush() { if (tts) { try { tts.stop(); } catch (e) {} } }\n  function speak(k, my) { const s = STEPS[k - 1] || {}; if (!narrate || !tts || my !== token) return Promise.resolve(); return tts.speak(s.say || s.cap || '').catch(() => {}); }\n  function show(k, isFresh) { token++; playing = false; hush(); fresh = !!isFresh; cur = Math.max(1, Math.min(N, k)); paint(fresh ? N : cur); upd(); }\n  async function playStep(k) {\n    const my = ++token; fresh = false; cur = k; paint(k - 1); paint(k); upd();\n    const d = reduce ? 0 : enter(k, my); const s = STEPS[k - 1] || {};\n    await Promise.all([wait(Math.max(d + 700, (+s.d || 0) * 1000, reduce ? 0 : 1600)), speak(k, my)]);\n    return my === token;\n  }\n  async function play() {\n    if (playing) { playing = false; token++; hush(); paint(cur); upd(); return; }\n    playing = true; let k = fresh || cur >= N ? 1 : cur + 1; upd();\n    while (playing) {\n      const ok = await playStep(k); if (!ok) return;\n      if (k >= N || stopEach) { playing = false; upd(); return; }\n      k++;\n    }\n  }\n  ctl.addEventListener('click', (e) => {\n    const b = e.target.closest('button[data-k]'); if (!b) return; const k = b.dataset.k;\n    if (k === 'play') play();\n    else if (k === 'prev') show(fresh ? 1 : cur - 1);\n    else if (k === 'next') { if (fresh) { playing = false; playStep(1).then(() => upd()); } else if (cur < N) { playing = false; playStep(cur + 1).then(() => upd()); } }\n    else if (k === 'dot') show(+b.dataset.n);\n    else if (k === 'all') show(N, true);\n  });\n  ctl.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k === 'stop') { stopEach = e.target.checked; upd(); } else if (k === 'narr') { narrate = e.target.checked; if (!narrate) hush(); } });\n  addEventListener('keydown', (e) => {\n    if (e.target.closest && e.target.closest('input,textarea')) return;\n    if (e.key === ' ') { e.preventDefault(); play(); } else if (e.key === 'ArrowRight') { e.preventDefault(); ctl.querySelector('[data-k=\"next\"]').click(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); show(fresh ? 1 : cur - 1); }\n  });\n  paint(N); upd(); ready.then(() => setTimeout(layoutCheck, 250));\n})();\n";
// ---- visuals in the style of her own slide deck ("Rough-First Text: Catch-Up Deck"; Nov 26, user: "create animated visuals, or another one
// that is create visuals … the same level of quality as the ones in my catch up text rough draft slides"): numbered stages with a worked
// example drawn as cells, bars and numbers, short captions, one legend, one dark takeaway bar. Claude writes only the <svg> (and, for an
// animated one, which step each part arrives in); the notebook supplies the page, the player and a check for clipped or overlapping labels.
const DECK_STYLE = '\n\nThe look: copy it exactly. It is the look of her own slide deck, which she likes.\n' +
  '- One <svg viewBox="0 0 680 H" width="100%" font-family="Inter, \'Helvetica Neue\', Arial, sans-serif"> with H between 280 and 620. The page behind it is #F7F5F0; do not paint a full-size background. The page already shows the eyebrow and the title above the figure, so the figure does not repeat them.\n' +
  '- Colours (hex only): ink #15213A (stage heads, key text, dark boxes); muted #4A5568 (captions, arrows); rule #D5CFC3 (thin borders); panel #ECE7DD; blue #2F6DB0 with fill #DCE7F4 (the inputs and the main object); orange #D2601F with fill #FBE3D6, orange text #A8480F and light orange #F29A5C (what is new, the answer, the one thing to notice; use it sparingly); neutral #E2DCD0 and #C9C2B4; off-white #FBFAF7. Anything blank or not yet known is dashed (stroke #B5AE9F, stroke-dasharray 6 4) with a "?". For values with a sign, a blue-to-orange scale (#6B96C3 … #F3E6DB … #D97E49) with a one-line legend of small swatches.\n' +
  '- Grammar: the idea as 3 to 5 numbered stages, left to right (two rows when there are more than 4). Each stage: a head "1 · Verb phrase" (15px, weight 700, ink), a small drawing of the worked example (cells for vectors or tokens, little bars for odds or sizes, the actual numbers), and a caption of 1 to 3 short lines (13px, muted) under it. Arrows between stages: 2.5px #4A5568 with a small triangular arrowhead <marker>; label an arrow with what it does ("softmax", "take slot 1") in 12px weight 600. A result that feeds the next round goes back as a dashed orange line with a label. When the idea contrasts two procedures (the right one and the tempting or naive one, before and after), add two side-by-side panels below the stages: the neutral one fill #F7F5F0 with a #D5CFC3 border, the one to remember fill #FBEFE6 with a #D2601F border; each has a bold coloured heading (blue #2F6DB0 / orange #A8480F, 14px) and 2 or 3 short lines (13px ink). End with ONE takeaway bar: a rect rx 10 fill #15213A across the full width, one sentence in #F7F5F0 (14px) whose key phrase is a <tspan> in #F29A5C, weight 600.\n' +
  '- Concrete, not abstract: a tiny worked example with real values, computed from the notes\' formulas and checked twice. Show the quantities themselves, not boxes with names. Small multiples of the same drawing make change visible.\n' +
  '- Text sizes only 12 (minor labels), 13 (captions), 14 (panel text), 15 (stage heads) and 18 to 22 (a big number). Never smaller than 12. A line of text is about 0.56 × font-size wide per character: break captions into separate <text> lines (same x, y + 1.35 × size), keep every line inside its own column, and leave 12px between columns. Nothing overlaps and nothing runs past the edges; leave 6px of margin inside the viewBox.\n' +
  '- Math in Unicode (μ, σ², xₜ, ∇, ≤, ∑, ŷ, →), never LaTeX or $.\n' +
  '- Plain SVG only: rect, line, path, polyline, circle, text, tspan, g, defs and marker. Absolute coordinates, no transform attributes, no foreignObject, no images, no <style>, no CSS animation, no script inside the svg. Give the svg an aria-label that describes the whole figure.';
const DECK_ANIM = '\n\nIt is an animated figure: the notebook\'s player builds it up step by step (play, next, previous, "stop after each step", narration). You mark when each part arrives:\n' +
  '- data-step="k" (k = 1, 2, …) on the <g> of each stage, together with its incoming arrow and its labels, so step k adds stage k. The contrast panels and the takeaway bar arrive in the last step or two. Parts that are always visible get no data-step.\n' +
  '- Inside a step, data-i="0", "1", "2"… on the parts sets the order they rise in (about 160 ms apart).\n' +
  '- Motion where it explains something: a small marker (a circle, or a <g> of cells) with data-step="k" data-flow="ID" travels along the <path id="ID"> during step k, for example a value moving into the next stage; draw the marker at the path\'s start point; data-flow-end="hide" removes it when it arrives; data-dur="1.4" sets the seconds. Draw such a path invisible (stroke="none") or as the arrow itself.\n' +
  '- data-count="0.6" on a <text> whose content is that number makes it count up as it appears (data-dp="1" for one decimal).\n' +
  '- data-out="k" hides something from step k on: for example a dashed "?" slot (data-out="3") that step 3 replaces with its value (data-step="3").\n' +
  '- After the </svg>, write <script type="application/json" id="nbsteps">[{"cap": the caption for step 1, one or two sentences, Unicode math, "say": the same in plain spoken words}, …]<\/script> with exactly one entry per step, in order. The captions tell the story; the figure carries the numbers.';
const DECK_PLAN_HEAD = 'You are designing ONE figure that explains an idea from a graduate student\'s lecture notes, in the style of her own slide deck (described below). A second step will draw it from your plan, so make the plan complete and exact. She will refine it later by pointing at what confuses her.\n' +
  'Find the single mechanism or contrast that makes the idea click. Choose the smallest concrete example from the notes (or the simplest one consistent with them) and work it out completely: every value the figure shows, computed from the formulas and checked twice. Then decide 3 to 5 stages, what each draws (with its exact values), its caption, the arrows and their labels, the optional contrast panels, the optional legend, and the one-sentence takeaway.\n' +
  'Reply with only JSON: {"eyebrow": 2 to 5 words in capitals naming the topic, "title": the figure\'s message as a full sentence under 70 characters, "example": the setting and its numbers, "stages": [{"head": "1 · Verb phrase", "draws": what is drawn, with exact values and positions, "caption": [1 to 3 lines of at most 26 characters each]}], "arrows": [{"from", "to", "label"}], "loop": optional, "contrast": optional [{"head", "lines"}, {"head", "lines"}], "legend": optional, "takeaway": one sentence with its key phrase between *asterisks*, "layout": the positions in the 680-wide canvas and the height H';
const DECK_DRAW_HEAD = 'Draw ONE figure that explains an idea from a graduate student\'s lecture notes, in the style of her own slide deck (described below).';
function deckSteps(anim) { return anim ? ', "steps": [{"adds": what this step adds, "cap": its caption (1 or 2 sentences, Unicode math), "say": the spoken text in plain words, "motion": optional, what moves along which arrow}] with one step per stage, the panels and takeaway in the last one or two}' : '}'; }
const DECK_HEAD = "<!doctype html>\n<html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<title>{TITLE}<\/title>\n" +
  "<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&family=Space+Grotesk:wght@500;600&display=swap\">\n<style>\n" +
  ":root { --paper:#F7F5F0; --ink:#15213A; --muted:#4A5568; --orange:#A8480F; --rule:#D5CFC3; color-scheme: light; }\n* { box-sizing: border-box; }\n" +
  "html, body { margin: 0; background: var(--paper); color: var(--ink); font: 14px/1.45 Inter, 'Helvetica Neue', Arial, sans-serif; }\nbody { padding: 16px 18px 14px; }\n" +
  ".eb { font: 600 11.5px/1.2 'Space Grotesk', Inter, Arial, sans-serif; letter-spacing: 1.5px; text-transform: uppercase; color: var(--orange); margin: 0 0 4px; }\n" +
  "h1 { font: 600 19px/1.25 'Space Grotesk', Inter, Arial, sans-serif; margin: 0 0 12px; color: var(--ink); }\n#fig { overflow-x: auto; }\n#fig svg { display: block; width: 100%; min-width: 520px; height: auto; }\n" +
  ".cap { min-height: 2.9em; margin: 10px 0 0; font-size: 14px; }\n.cap b { color: var(--orange); font-weight: 600; }\n" +
  ".ctl { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-top: 8px; font: 12.5px Inter, Arial, sans-serif; color: var(--muted); }\n" +
  ".ctl button { border: 1px solid var(--rule); background: #FBFAF7; color: var(--ink); border-radius: 6px; padding: 3px 9px; cursor: pointer; font: inherit; }\n" +
  ".ctl button.go { background: var(--ink); border-color: var(--ink); color: var(--paper); }\n.ctl .dots { display: inline-flex; gap: 3px; }\n.ctl .dots button { min-width: 26px; padding: 3px 6px; }\n" +
  ".ctl button[aria-current=\"true\"] { border-color: #D2601F; color: var(--orange); font-weight: 600; }\n.ctl label { display: inline-flex; gap: 4px; align-items: center; }\n.grow { flex: 1; }\n" +
  "</style></head><body>\n";
function deckPage(eyebrow, title, body, anim) {
  return DECK_HEAD.replace('{TITLE}', escTxt(title)) + (eyebrow ? '<p class="eb">' + escTxt(eyebrow) + '</p>\n' : '') + '<h1>' + escTxt(title) + '</h1>\n<div id="fig">\n<!--NBDECK-BODY-->\n' + body + '\n<!--NBDECK-END-->\n</div>\n' +
    (anim ? '<p class="cap" id="cap"></p>\n<div class="ctl" id="ctl"></div>\n' : '') + '<script>\n' + DECK_ENGINE + '\n</' + 'script>\n</body></html>\n';
}
function deckBody(html) { const m = String(html || '').match(/<!--NBDECK-BODY-->\n?([\s\S]*?)\n?<!--NBDECK-END-->/); return m ? m[1] : null; }
function deckRewrap(html, body) { return String(html).replace(/(<!--NBDECK-BODY-->\n?)[\s\S]*?(\n?<!--NBDECK-END-->)/, (m, a, b) => a + body + b); }
// Claude's answer → the svg (and the step list), nothing else
function cleanDeck(t) {
  let s = String(t || '').replace(/<!--\s*CHANGE:[\s\S]*?-->/i, '').trim(); const f = s.match(/```(?:svg|html|xml)?\s*([\s\S]*?)```/i); if (f) s = f[1].trim();
  const i = s.search(/<svg[\s>]/i); if (i > 0) s = s.slice(i); const j = s.lastIndexOf('</svg>'); let out = j >= 0 ? s.slice(0, j + 6) : s;
  const st = s.match(/<script[^>]*id=["']nbsteps["'][^>]*>[\s\S]*?<\/script>/i); if (st && out.indexOf(st[0]) < 0) out += '\n' + st[0];
  return out.replace(/<script(?![^>]*nbsteps)[^>]*>[\s\S]*?<\/script>/gi, '').replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '');
}
STUDY_ERR.not_svg = 'Claude’s answer wasn’t the figure.';

// ---- one visual with versions and a confusion loop
// meta at study/vis_<key>: { cur, n, log: [{ n, from, confusion, spot, change, at }] }; bodies at study/visv_<key>_<n>: { html, madeBy, trunc, at }
// key 'c<claim id>' = a visual made in an old spine (Recall → ⋯ → Earlier spine); 'b<block id>' = an interactive block in the notes (its current version is also b.html)
class VisLoop {
  constructor(host, o) { this.host = host; this.o = o; this.docId = o.docId; this.key = o.key; this.meta = null; this.bodies = {}; this.probs = []; this.spot = null; this.busy = null; }
  get isBlock() { return !!this.o.blockId; }
  block() { return this.isBlock && this.docId === state.docId ? state.blocks.get(this.o.blockId) : null; }
  async load() {
    this.meta = await StudyDB.get(this.docId, 'vis_' + this.key);
    const b = this.block();
    if (!this.meta && b && b.html) this.meta = { cur: 1, n: 1, log: [], lazy: true }; // an older interactive: it becomes version 1 when first changed
    if (this.meta && !this.meta.lazy) { const v = await this.body(this.meta.cur); if (v) this.madeBy = v.madeBy || ''; }
    return this.meta;
  }
  async body(n) {
    if (this.bodies[n]) return this.bodies[n];
    const b = this.block(); if (b && this.meta && n === this.meta.cur && b.html && this.meta.lazy) return (this.bodies[n] = { html: b.html });
    const v = await StudyDB.get(this.docId, 'visv_' + this.key + '_' + n); if (v) this.bodies[n] = v;
    if (!v && b && n === this.meta.cur) return { html: b.html };
    return v;
  }
  saveMeta() { const m = clone(this.meta); delete m.lazy; StudyDB.put(this.docId, 'vis_' + this.key, m); }
  // ---------- UI
  async mount() {
    this.host.classList.add('vl'); this.host._vl = this;
    if (!this.meta) await this.load();
    this.render();
  }
  render() {
    const h = this.host, m = this.meta, blk = this.isBlock;
    if (!m) {
      h.innerHTML = '<div class="vlempty"><button class="btn go" data-vl="make">' + (this.deckKind() ? (this.deckKind() === 'deckanim' ? '◇ Make the animated visual' : '◇ Make the visual') : '◇ Make the animated visual for this idea') + '</button><span class="hint">Claude Opus draws it once (one to three minutes). Then you point at whatever confuses you, and it changes the visual.</span></div><div class="vlbusy"></div>';
      this.wire(); this.reBusy(); return;
    }
    const vs = Array.from({ length: m.n }, (_, i) => i + 1);
    const cur = (m.log || []).find(x => x.n === m.cur);
    h.innerHTML = '<div class="vlhead">' + (vs.length > 1 ? '<span class="vlvers">' + vs.map(n => '<button data-vln="' + n + '" aria-pressed="' + (n === m.cur) + '" title="Version ' + n + '">' + n + '</button>').join('') + '</span>' : '') +
      '<span class="vlchg">' + (cur && cur.from ? 'v' + cur.from + ' → v' + cur.n + ': ' + esc(cur.change || '') : (m.cur === 1 ? 'Version 1' : '')) + '</span>' +
      (this.madeBy ? '<span class="vlby">Made by ' + esc(this.madeBy) + '</span>' : '') + '<span class="grow"></span><button class="lnk muted" data-vl="remake" title="Claude Opus 5.5 at high effort draws a new first version; your versions so far stay">↻ New version from scratch</button><button class="lnk muted" data-vl="code">Copy code</button></div>' +
      '<div class="vlprob" hidden></div>' +
      (blk ? '' : '<div class="vlframe"><iframe sandbox="allow-scripts" title="' + esc(this.o.title || 'Visual') + '"></iframe></div>') +
      '<div class="vlbar"><div class="vlrow"><button class="btn go vlpoint" data-vl="pick" title="Then click the spot in the visual that confuses you">◎ Point at what’s confusing</button><span class="vlspot" hidden></span>' +
      '<textarea rows="1" class="vlin" placeholder="What doesn’t make sense? e.g. why does the dashed curve fall behind as t grows?"></textarea><button class="btn" data-vl="fix">Fix the visual</button></div>' +
      (lsGet('nb.vlhint') ? '' : '<div class="vlhint">Click <b>◎</b>, then the spot in the visual that confuses you, and say why. Claude changes the visual itself, not the text. <button class="lnk" data-vl="hintok">Got it</button></div>') +
      '<div class="vlbusy"></div></div><div class="vllog"></div>';
    if (!blk) { const fr = h.querySelector('iframe'); fr._vis = this; this.frame = fr; this.probs = []; this.body(m.cur).then(v => { if (!v) { this.problem('This version could not be loaded.'); return; } fr.srcdoc = widgetDoc(v.html, null); if (v.trunc || looksCut(v.html)) this.problem('Claude’s answer was cut off before the page was finished.'); if (!looksLikePage(v.html)) this.problem(STUDY_ERR.not_html); }); }
    else { const b = this.block(); const fr = b && $('b-' + b.id) && $('b-' + b.id).querySelector('iframe[data-wid]'); this.probs = []; if (fr) { fr._vis = this; this.frame = fr; for (const d of fr._early || []) { if (d.type === 'frame-error') this.problem(d.msg); else if (d.type === 'frame-loaded' && d.textLen < 5 && !d.visuals) this.problem('The page rendered nothing visible.'); } fr._early = []; } }
    this.renderLog(); this.wire(); this.reBusy();
  }
  reBusy() { if (this.busy && this.busyHtml) { const s = this.host.querySelector('.vlbusy'); if (s) s.innerHTML = this.busyHtml; const e0 = this.host.querySelector('.vlempty'); if (e0) e0.hidden = true; } }
  renderLog() {
    const L = (this.meta && this.meta.log || []).filter(x => x.confusion); const el = this.host.querySelector('.vllog'); if (!el) return;
    if (!L.length) { el.innerHTML = ''; return; }
    const show = this.allLog ? L : L.slice(-2);
    el.innerHTML = show.map(x => '<div class="vlline" title="' + esc('You: ' + x.confusion + '\nFix: ' + (x.change || '')) + '"><b>Confused:</b> ' + esc(x.confusion) + ' <span class="vlarr">→</span> <b>Fixed:</b> ' + esc(x.change || '') + ' <span class="hint">(v' + x.from + '→v' + x.n + ')</span></div>').join('') +
      (L.length > 2 ? '<button class="lnk muted" data-vl="alllog">' + (this.allLog ? 'Show fewer' : 'All ' + L.length + ' confusions') + '</button>' : '');
  }
  wire() { if (!this.host._wired) { this.host._wired = true; this.host.addEventListener('click', e => this.click(e)); this.host.addEventListener('keydown', e => { if (e.target.classList.contains('vlin') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); this.revise(); } }); this.host.addEventListener('input', e => { if (e.target.classList.contains('vlin')) { e.target.style.height = 'auto'; e.target.style.height = Math.min(160, e.target.scrollHeight) + 'px'; } }); } }
  click(e) {
    const n = e.target.closest('[data-vln]'); if (n) { this.switchTo(+n.dataset.vln); return; }
    const a = e.target.closest('[data-vl]'); if (!a) return; const k = a.dataset.vl;
    if (k === 'make') this.make();
    else if (k === 'remake') { const m = modal('<div style="width:min(440px,calc(100vw - 48px));font:13px var(--f-ui)"><b>Make a new version from scratch?</b><p class="hint">Claude Opus 5.5 at high effort plans and draws a new visual for this idea, without looking at the current one. It becomes the next version; the versions you have stay, and you can switch back. Usually three to six minutes.</p><div style="display:flex;gap:6px;justify-content:flex-end;margin-top:10px"><button class="btn" data-x="cancel">Cancel</button><button class="btn go" data-x="go">Make it</button></div></div>'); m.querySelector('[data-x="go"]').onclick = () => { m.remove(); this.make(); }; }
    else if (k === 'pick') this.setPick(!this.picking);
    else if (k === 'fix') this.revise();
    else if (k === 'repair') this.repair();
    else if (k === 'hintok') { lsSet('nb.vlhint', '1'); const x = this.host.querySelector('.vlhint'); if (x) x.remove(); }
    else if (k === 'alllog') { this.allLog = !this.allLog; this.renderLog(); }
    else if (k === 'clearspot') { this.spot = null; this.showSpot(); }
    else if (k === 'code') this.body(this.meta.cur).then(v => v && copyText(v.html, 'Copied the visual’s code'));
    else if (k === 'stop') { if (this.busy) this.busy.abort(); }
    else if (k === 'again') this.retry(false); else if (k === 'fast') this.retry(true);
  }
  async switchTo(n) {
    if (!this.meta || n === this.meta.cur) return;
    const v = await this.body(n); if (!v) { toast('That version could not be loaded'); return; }
    this.meta.cur = n; this.madeBy = v.madeBy || ''; delete this.meta.lazy; this.saveMeta();
    const b = this.block(); if (b) { b.html = v.html; Store.saveBlock(this.docId, b, 0); const el = $('b-' + b.id); if (el) { const sl = el.querySelector('.slot'); sl.dataset.sig = ''; renderBlock(b); } }
    this.render();
  }
  problem(msg) {
    if (!msg || this.probs.includes(msg)) return; this.probs.push(msg);
    const p = this.host.querySelector('.vlprob'); if (!p) return; p.hidden = false;
    if (this.autoFix && !this.busy) { // a brand-new visual that reports a problem is fixed once without asking
      p.innerHTML = '<div><b>This new visual reported a problem</b> <span class="hint">' + esc(this.probs.slice(0, 3).join(' · ')) + '</span> · Claude is fixing it…</div>';
      clearTimeout(this.afT); this.afT = setTimeout(() => { if (this.autoFix && !this.busy) { this.autoFix = false; this.repair(false, true); } }, 2500); return;
    }
    p.innerHTML = '<div><b>This visual didn’t work.</b> <span class="hint">' + esc(this.probs.slice(0, 3).join(' · ')) + '</span></div><button class="btn go" data-vl="repair">Fix it</button>';
  }
  setPick(on) {
    this.picking = on; const b = this.host.querySelector('[data-vl="pick"]');
    if (b) b.textContent = on ? 'Now click the spot in the visual… (Esc cancels)' : (this.spot ? '◎ Point somewhere else' : '◎ Point at what’s confusing');
    const wrap = this.frame && (this.frame.closest('.vlframe') || this.frame.closest('.widget')); if (wrap) wrap.classList.toggle('picking', !!on);
    try { this.frame.contentWindow.postMessage({ type: 'pick', on: !!on }, '*'); } catch (er) {}
    if (on && this.frame) this.frame.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  picked(sp) {
    this.spot = { tag: String(sp.tag || '').slice(0, 20), text: String(sp.text || '').slice(0, 200), x: Number.isFinite(sp.x) ? sp.x : null, y: Number.isFinite(sp.y) ? sp.y : null, screen: String(sp.screen || '').slice(0, 1500) };
    this.setPick(false); this.showSpot(); const t = this.host.querySelector('.vlin'); if (t) t.focus();
  }
  showSpot() {
    const c = this.host.querySelector('.vlspot'); if (!c) return; const s = this.spot;
    if (!s) { c.hidden = true; return; } c.hidden = false;
    c.innerHTML = 'At ' + esc(s.text ? '“' + s.text.slice(0, 50) + (s.text.length > 50 ? '…' : '') + '”' : 'the ' + s.tag) + (s.x != null ? ' (' + s.x + '%, ' + s.y + '%)' : '') + ' <button class="lnk muted" data-vl="clearspot" aria-label="Clear the spot">×</button>';
    const b = this.host.querySelector('[data-vl="pick"]'); if (b && !this.picking) b.textContent = '◎ Point somewhere else';
  }
  // ---------- Claude
  context() { return typeof this.o.context === 'function' ? this.o.context() : String(this.o.context || ''); }
  async ask(prompt, label, model, kind, hint) {
    const sample = await getSample(); if (!sample) { toast('This needs Claude, which isn’t available in this view.'); return null; }
    if (this.busy) { toast('Claude is already working on this visual'); return null; }
    kind = kind || 'html';
    const ctl = new AbortController(); this.busy = ctl; const slot = this.host.querySelector('.vlbusy');
    this.busyHtml = '<div class="vlgen"><span class="spin" aria-hidden="true"></span><div><b>' + esc(label) + '</b><div class="hint vlprog">' + esc(hint || 'Claude Opus thinks first, then writes; usually one to three minutes.') + '</div></div><button class="btn" data-vl="stop">Stop</button></div>';
    if (slot) slot.innerHTML = this.busyHtml; { const e0 = this.host.querySelector('.vlempty'); if (e0) e0.hidden = true; }
    try {
      const r = await sample(prompt, Object.assign({ signal: ctl.signal, cache: false, onText: u => { const p = this.host.querySelector('.vlprog'); if (p) p.textContent = 'Written so far: ' + (u.text.length / 1000).toFixed(1) + ' KB'; } }, model));
      this.lastMadeBy = madeByOf(r, model); this.lastTrunc = !!r.truncated;
      if (kind === 'html' && !looksLikePage(r.text)) throw { code: 'not_html' };
      if (kind === 'js' && !(/\bSCENES\b/.test(r.text) && /\bDRAW\b/.test(r.text))) throw { code: 'not_js' };
      if (kind === 'svg' && !/<svg[\s>]/i.test(r.text)) throw { code: 'not_svg' };
      if (!String(r.text || '').trim()) throw { code: 'empty_completion' };
      return r.text;
    } catch (e) {
      if (!(e && e.code === 'cancelled') && slot) { slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(studyErr(e)) + ' <span class="hint">(' + esc((e && e.code) || 'unknown') + ')</span></div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return null; }
      if (slot) slot.innerHTML = ''; return null;
    } finally { if (this.busy === ctl) { this.busy = null; this.busyHtml = null; } const s2 = this.host.querySelector('.vlbusy .vlgen'); if (s2) s2.remove(); const e1 = this.host.querySelector('.vlempty'); if (e1) e1.hidden = false; }
  }
  retry(fast) { const slot = this.host.querySelector('.vlbusy'); if (slot) slot.innerHTML = ''; return this.last === 'make' ? this.make(fast) : this.last === 'repair' ? this.repair(fast, this.lastAuto) : this.revise(fast, this.lastConf); }
  async addVersion(html, entry) {
    const m = this.meta || (this.meta = { cur: 0, n: 0, log: [] });
    if (m.lazy) { const b = this.block(); StudyDB.put(this.docId, 'visv_' + this.key + '_1', { html: b ? b.html : '', at: now(), madeBy: '' }); delete m.lazy; }
    const n = m.n + 1; const v = { html, madeBy: this.lastMadeBy || '', trunc: this.lastTrunc, at: now() };
    this.bodies[n] = v; StudyDB.put(this.docId, 'visv_' + this.key + '_' + n, v);
    m.n = n; m.cur = n; m.log = (m.log || []).concat([Object.assign({ n, at: now() }, entry)]).slice(-60); this.madeBy = v.madeBy; this.saveMeta();
    const b = this.block(); if (b) { b.html = html; Store.saveBlock(this.docId, b, 0); const el = $('b-' + b.id); if (el) { const sl = el.querySelector('.slot'); sl.dataset.sig = ''; renderBlock(b); return; } }
    this.render();
  }
  // First version, from scratch: Opus 5.5 at high effort, in two short calls so the thinking fits the time limit —
  // a storyboard (JSON: steps, captions, every number computed), then only the animation's own code (model, SCENES, DRAW),
  // which the notebook wraps in its tested player (steps, captions, stop after each step, narration, controls).
  async make(fast) {
    if (this.deckKind()) return this.makeDeck(fast);
    this.last = 'make'; const first = !this.meta || !this.meta.n;
    if (fast) { // the faster fallback: one call at the standard tier, same two-part shape
      const code = await this.ask(VIS_CODE_HEAD + '\n\nPlan the animation yourself first (4 to 7 steps), then write the code.\n\n' + this.context() + VIS_RULES, 'Claude is drawing the visual…', { modelTier: 'default' }, 'js');
      if (!code) return;
      await this.addVersion(visPage(this.o.title || 'Visual', '', cleanJS(code)), { from: first ? 0 : this.meta.cur, confusion: '', change: first ? 'First version (faster model).' : 'New version from scratch (faster model).' });
      return;
    }
    const plan = await this.ask(VIS_PLAN_HEAD + '\n\n' + this.context() + VIS_RULES, 'Claude Opus is planning the steps… (1 of 2)', OPUS('high'), 'json', 'Opus at high effort plans the example, the steps and every number first. Both parts together usually take three to six minutes.');
    if (!plan) return;
    let sb; try { sb = parseJSONReply(plan); } catch (e) { sb = null; }
    if (!sb || !Array.isArray(sb.steps) || !sb.steps.length) { const slot = this.host.querySelector('.vlbusy'); this.lastErrPlan = true; if (slot) slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(STUDY_ERR.invalid_json) + '</div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return; }
    const code = await this.ask(VIS_CODE_HEAD + '\n\nThe plan (follow it; keep its captions, spoken texts and numbers):\n' + JSON.stringify(sb).slice(0, 20000) + '\n\nFor reference, the idea and the notes:\n' + this.context(), 'Claude Opus is writing the animation… (2 of 2)', OPUS('high'), 'js', 'Opus at high effort writes the animation’s own code; the notebook supplies the player around it.');
    if (!code) return;
    await this.addVersion(visPage(String(sb.title || this.o.title || 'Visual'), String(sb.sub || ''), cleanJS(code)), { from: first ? 0 : this.meta.cur, confusion: '', change: first ? 'First version.' : 'New version from scratch.' });
    this.autoFix = true; clearTimeout(this.afEnd); this.afEnd = setTimeout(() => { this.autoFix = false; }, 12000); // problems in the first seconds are fixed once, automatically
  }
  // ---- figures in the style of her slides: 'deck' (still) or 'deckanim' (built up step by step); the kind lives on the block (b.vk)
  deckKind() { const b = this.block(); return (b && b.vk) || this.o.kind || null; }
  // first version: Opus 5.5 at high effort in two calls, like the animated visuals — a plan (the worked example, every value,
  // the stages, captions and takeaway), then only the <svg>; the notebook wraps it in the page and, for an animated one, the player
  async makeDeck(fast) {
    const anim = this.deckKind() === 'deckanim', first = !this.meta || !this.meta.n; this.last = 'make';
    const ctx = '\n\nThe idea and her notes:\n' + this.context(); let plan = null;
    if (!fast) {
      const p = await this.ask(DECK_PLAN_HEAD + deckSteps(anim) + '.' + DECK_STYLE + (anim ? DECK_ANIM : '') + ctx, 'Claude Opus is planning the figure… (1 of 2)', OPUS('high'), 'json', 'Opus at high effort works out the example, the stages and every value first. Both parts together usually take three to six minutes.');
      if (!p) return;
      try { plan = parseJSONReply(p); } catch (e) { plan = null; }
      if (!plan || !Array.isArray(plan.stages) || !plan.stages.length) { const slot = this.host.querySelector('.vlbusy'); if (slot) slot.innerHTML = '<div class="vlerr" role="alert"><div><b>That didn’t work.</b> ' + esc(STUDY_ERR.invalid_json) + '</div><div class="vlrow"><button class="btn" data-vl="again">Try again</button><button class="btn" data-vl="fast">Try a faster model</button></div></div>'; return; }
    }
    const svg = await this.ask(DECK_DRAW_HEAD + (plan ? '\n\nThe plan (follow it; keep its values, captions' + (anim ? ', steps' : '') + ' and takeaway):\n' + JSON.stringify(plan).slice(0, 20000)
        : '\n\nPlan it first: the mechanism or contrast that makes the idea click, the smallest worked example (compute every value twice), 3 to 5 stages and a one-sentence takeaway.') +
      DECK_STYLE + (anim ? DECK_ANIM : '') + ctx + '\n\nReply with ONLY the <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ': no HTML page around it, no code fences, no prose.',
      plan ? 'Claude Opus is drawing the figure… (2 of 2)' : 'Claude is drawing the figure…', fast ? { modelTier: 'default' } : OPUS('high'), 'svg', 'Opus at high effort draws the figure; the notebook supplies the page' + (anim ? ' and the player' : '') + ' around it.');
    if (!svg) return;
    const title = String((plan && plan.title) || this.o.title || 'Visual'), eyebrow = String((plan && plan.eyebrow) || (anim ? 'Animated visual' : 'Visual'));
    await this.addVersion(deckPage(eyebrow, title, cleanDeck(svg), anim), { from: first ? 0 : this.meta.cur, confusion: '', change: (first ? 'First version' : 'New version from scratch') + (fast ? ' (faster model).' : '.') });
    this.autoFix = true; clearTimeout(this.afEnd); this.afEnd = setTimeout(() => { this.autoFix = false; }, 12000); // clipped or overlapping labels in a new figure are fixed once, automatically
  }
  async reviseDeck(base, conf, spot, ta, fast, hist) {
    const anim = /id="ctl"/.test(base.html), from = this.meta.cur;
    const ask = 'You drew the figure below for a graduate student studying the lecture notes that follow. She is confused, and you will revise the figure to resolve exactly that confusion.\n\n' +
      'Her confusion, in her words: "' + conf.slice(0, 1500) + '"\n' +
      (spot ? 'She pointed at the ' + spot.tag + (spot.text ? ' reading "' + spot.text + '"' : '') + (spot.x != null ? ', at ' + spot.x + '% across and ' + spot.y + '% down the figure' : '') + '.\n' : '') +
      (hist ? 'Earlier confusions and how you fixed them:\n' + hist + '\n' : '') +
      '\nHow to revise: change the figure itself (a stage, a label, a highlighted cell, an arrow and its label, a small worked number, a side-by-side contrast panel) rather than adding paragraphs. If her words reveal a misconception, show in the figure why it is wrong. Keep everything that already works and keep the look. Recompute every value you add or change from the formulas.' + (anim ? ' Keep the steps in order; when you change a caption, change its spoken text too.' : '') + '\n';
    const text = await this.ask(ask + DECK_STYLE + (anim ? DECK_ANIM : '') + '\n\nStart your reply with an HTML comment <!--CHANGE: one sentence saying what you changed--> and then the complete revised <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ', nothing else.\n\n' + this.context() + '\n\nThe current figure (version ' + from + '):\n' + deckBody(base.html).slice(0, 60000),
      'Claude is changing the figure for your question…', fast ? { modelTier: 'default' } : OPUS('medium'), 'svg');
    if (!text) return null;
    const m = text.match(/<!--\s*CHANGE:\s*([\s\S]*?)-->/i); const change = m ? m[1].trim().slice(0, 300) : 'Revised for your question.';
    await this.addVersion(deckRewrap(base.html, cleanDeck(text)), { from, confusion: conf.slice(0, 500), spot: spot ? { tag: spot.tag, text: spot.text, x: spot.x, y: spot.y } : null, change });
    this.spot = null; if (ta && ta.isConnected) ta.value = '';
    return { from, n: this.meta.n, change };
  }
  async repairDeck(base, probs, fast, auto) {
    const anim = /id="ctl"/.test(base.html); const model = fast ? { modelTier: 'default' } : OPUS(auto ? 'high' : 'medium');
    const text = await this.ask('The figure below was drawn for a graduate student. In the browser it has problems. What the page reported:\n' + probs + '\n\nFind the cause and return the complete corrected <svg>…</svg>' + (anim ? ' followed by the nbsteps script' : '') + ' and nothing else: no HTML page, no code fences. For labels that overlap or run past an edge, move them, break them into shorter lines or shorten the words, and make the viewBox taller if you need room. Keep everything else.' + DECK_STYLE + (anim ? DECK_ANIM : '') + '\n\n' + this.context() + '\n\nThe figure:\n' + deckBody(base.html).slice(0, 60000),
      auto ? 'Claude found a problem in the new figure and is fixing it…' : 'Claude is fixing the figure…', model, 'svg');
    if (!text) return;
    await this.addVersion(deckRewrap(base.html, cleanDeck(text)), { from: this.meta.cur, confusion: '', change: (auto ? 'Fixed automatically: ' : 'Fixed: ') + this.probs.slice(0, 2).join('; ').slice(0, 200) });
  }
  async revise(fast, again) {
    if (!this.meta) return this.make(fast);
    const ta = this.host.querySelector('.vlin'); const conf = again || (ta ? ta.value.trim() : '');
    if (!conf) { toast('Say what doesn’t make sense first'); if (ta) ta.focus(); return; }
    this.last = 'revise'; this.lastConf = conf;
    const base = await this.body(this.meta.cur); if (!base) { toast('The current version could not be loaded'); return; }
    const hist = (this.meta.log || []).filter(x => x.confusion).slice(-8).map(x => '- (v' + x.n + ') "' + x.confusion + '" → ' + x.change).join('\n');
    const spot = this.spot, js = visBody(base.html);
    if (deckBody(base.html) != null) return this.reviseDeck(base, conf, spot, ta, fast, hist);
    const ask = 'You built the explainer below for a graduate student studying the lecture notes that follow. She is confused, and you will revise it to resolve exactly that confusion.\n\n' +
      'Her confusion, in her words: "' + conf.slice(0, 1500) + '"\n' +
      (spot ? 'She pointed at the ' + spot.tag + (spot.text ? ' reading "' + spot.text + '"' : '') + (spot.x != null ? ', at ' + spot.x + '% across and ' + spot.y + '% down that figure' : '') + '.\nWhat was on her screen when she pointed: "' + spot.screen + '"\n' : '') +
      (hist ? 'Earlier confusions and how you fixed them:\n' + hist + '\n' : '') +
      '\nHow to revise: change the visual itself (a step, a label, an annotation, a highlighted element, an arrow, a small worked number, a side-by-side comparison) rather than adding paragraphs. If her words reveal a misconception, show directly in the figure why it is wrong. Keep everything that already works; if you add a step, put it where the confusion arises, and keep every step starting where the last one ended; when you change a caption, change its spoken text too. Do not make it longer than the fix needs. Redraws can introduce errors: recompute every number you add or change from the formulas, and keep or add a console.assert for each number a caption or label states.\n';
    const text = js
      ? await this.ask(ask + VIS_API + '\nStart your reply with a line "// CHANGE: one sentence saying what you changed", then the complete revised JavaScript (model, SCENES, DRAW) and nothing else: no HTML, no code fences.' + VIS_RULES + '\n\n' + this.context() + '\n\nThe current code (version ' + this.meta.cur + '):\n' + js.slice(0, 60000), 'Claude is changing the visual for your question…', fast ? { modelTier: 'default' } : OPUS('medium'), 'js')
      : await this.ask(ask + 'Start your reply with an HTML comment <!--CHANGE: one sentence saying what you changed--> and then the complete revised document.' + VIS_RULES + VIS_FORMAT + '\n\n' + this.context() + '\n\nThe current explainer (version ' + this.meta.cur + '):\n' + String(base.html).slice(0, 120000), 'Claude is changing the visual for your question…', fast ? { modelTier: 'default' } : OPUS('medium'));
    if (!text) return null;
    const m = js ? text.match(/\/\/\s*CHANGE:\s*(.+)/) : text.match(/<!--\s*CHANGE:\s*([\s\S]*?)-->/i);
    const change = m ? m[1].trim().slice(0, 300) : 'Revised for your question.';
    const from = this.meta.cur;
    const html = js ? visRewrap(base.html, cleanJS(text.replace(/^.*\/\/\s*CHANGE:.*$/m, ''))) : cleanHTML(text.replace(/<!--\s*CHANGE:[\s\S]*?-->/i, ''));
    await this.addVersion(html, { from, confusion: conf.slice(0, 500), spot: spot ? { tag: spot.tag, text: spot.text, x: spot.x, y: spot.y } : null, change });
    this.spot = null; if (ta && ta.isConnected) ta.value = '';
    return { from, n: this.meta.n, change };
  }
  async repair(fast, auto) {
    if (!this.meta) return; this.last = 'repair'; this.lastAuto = auto;
    const base = await this.body(this.meta.cur); if (!base) return;
    const js = visBody(base.html), probs = this.probs.slice(0, 6).join('\n');
    if (deckBody(base.html) != null) return this.repairDeck(base, probs, fast, auto);
    const model = fast ? { modelTier: 'default' } : OPUS(auto ? 'high' : 'medium');
    const text = js
      ? await this.ask('The animation code below was written for a graduate student. In the browser it does not work. What the page reported:\n' + probs + '\n\nFind the cause and return the complete corrected JavaScript (model, SCENES, DRAW) and nothing else: no HTML, no code fences. If a built-in check of a number failed, recompute that number from the formulas and fix whichever is wrong, the caption or the code. Keep everything else.' + VIS_API + '\n\n' + this.context() + '\n\nThe code:\n' + js.slice(0, 60000), auto ? 'Claude found a problem in the new visual and is fixing it…' : 'Claude is fixing the visual…', model, 'js')
      : await this.ask('The HTML explainer below was built for a graduate student. It does not work in the browser. What the page reported:\n' + probs + '\n\nFind the cause and return the complete, working document. If it was cut off before the end, do not continue it: rewrite it more compactly, under about 25 KB. If a library failed to load, remove the dependency and use plain canvas or SVG. If a built-in check of a number failed, recompute that number from the formulas and fix the caption or the code, whichever is wrong. Keep the content and design otherwise.' + VIS_FORMAT + '\n\n' + this.context() + '\n\nThe broken HTML:\n' + String(base.html).slice(0, 120000), 'Claude is fixing the visual…', model);
    if (!text) return;
    await this.addVersion(js ? visRewrap(base.html, cleanJS(text)) : cleanHTML(text), { from: this.meta.cur, confusion: '', change: (auto ? 'Fixed automatically: ' : 'Fixed: ') + this.probs.slice(0, 2).join('; ').slice(0, 200) });
  }
}

// interactive blocks in the notes get the same loop (versions, pointing, Fix it, one-line log of confusions under the block)
const VLB = {
  live: {},
  mount(el, b) {
    if (!b.html && !b.vk) return null; const w = el.querySelector('.widget'); if (!w) return null;
    let host = w.querySelector('.vlslot'); if (!host) { host = document.createElement('div'); host.className = 'vlslot'; w.appendChild(host); }
    if (host._vl && host._vl.docId === state.docId) { host._vl.render(); return host._vl.ready; }
    let v = VLB.live[b.id];
    if (v && v.docId === state.docId) { v.host = host; host._vl = v; host.classList.add('vl'); v.ready = Promise.resolve(v.ready).then(() => v.render()); return v.ready; } // the same loop, so work in progress keeps showing
    v = new VisLoop(host, { docId: state.docId, key: 'b' + b.id, blockId: b.id, title: b.ask, kind: b.vk || null, context: () => VLB.context(b.id) });
    VLB.live[b.id] = v; v.ready = v.mount(); return v.ready;
  },
  async start(id) { const b = state.blocks.get(id), el = $('b-' + id); if (!b || !el) return; await VLB.mount(el, b); const v = VLB.live[id]; if (v) v.make(); },
  context(id) {
    const b = state.blocks.get(id) || {}; const m = state.docs.get(state.docId) || {};
    const src = (b.fromIds && b.fromIds.length ? b.fromIds : b.from ? [b.from] : []).map(x => state.blocks.get(x)).filter(Boolean);
    return 'Course: ' + (m.course || '') + '. The ' + (b.vk ? 'figure' : 'interactive') + ' was asked for as: "' + (b.ask || '') + '".\n' + (b.quote ? 'She had selected these words in her notes: "' + b.quote + '"\n' : '') +
      (src.length ? 'The part of her notes it is about (LaTeX):\n' + src.map(x => aiSrc(x)).join('\n\n').slice(0, 6000) + '\n\n' : '') + 'Her notes around it, for notation:\n' + docContextNear(src.length ? src[0].id : id, 5000);
  }
};

document.addEventListener('click', e => { Extras.click(e); Folds.click(e); });

// ---------------------------------------------------------------- boot
async function boot() {
  await Store.init(); setSave('ok'); Drive.init();
  let first = true;
  Store.watchDocs((list, meta) => {
    const cur = state.docs.get(state.docId);
    state.docs = new Map(list.filter(d => d && d.id && !PURGING.has(d.id)).map(d => [d.id, JSON.parse(JSON.stringify(d))]));
    if (cur && state.docs.has(cur.id) && document.activeElement === $('dtitle')) state.docs.get(cur.id).title = cur.title;
    renderSide();
    if (first && !meta.fromCache) {
      first = false;
      const last = lsGet('nb.last'); const live = liveDocs();
      const pick = (last && state.docs.has(last) && !state.docs.get(last).trashed) ? last : (live[0] && live[0].id);
      if (pick) openDoc(pick); else newDoc('', { blank: true });
      for (const id of [...PURGING]) purgeDoc(id); // finish deletions cut short last time
      Panel.restorePage();
    }
  });
}
window.__nbScratch = () => Scratch; Object.assign(window.__nb, { newDoc, openDoc });

// ---------------------------------------------------------------- the notes as Claude reads them: "[block id] type: text", extras tagged
function notesForAI(list, open, max) {
  const parts = [], cap = max || 40000; let n = 0;
  for (const b of list) {
    if (b.type === 'page' || (b.type === 'ink' && !(b.ink && b.ink.text))) continue;
    let s; try { s = open ? aiSrc(b) : (b.title ? b.title + ': ' : '') + (b.text || b.ask || ''); } catch (e) { s = b.text || ''; }
    s = b.type === 'image' ? ((b.img && b.img.cap) || '') : String(s || '').replace(/\s+\n/g, '\n').trim(); if (!s) continue;
    parts.push('[' + b.id + '] ' + (b.type === 'box' ? b.kind : b.type === 'image' ? 'figure' : b.type) + (Extras.why(b) ? ' (extra)' : '') + ': ' + s.slice(0, 1600)); n += parts[parts.length - 1].length;
  }
  return (n > cap ? parts.map(p => p.slice(0, Math.max(200, Math.floor(1600 * cap / n)))) : parts).join('\n').slice(0, cap);
}
// ---------------------------------------------------------------- what other files (js/recall.js) may use of this one. Everything else here is private.
window.NB = Object.assign(window.NB || {}, {
  state, KINDS, RT,                      // state.docs: Map of note details; state.blocks: Map of the open note's blocks
  esc, uid, now, hash, plain, clone, fmtDate, lsGet, lsSet,
  toast, openMenu, modal, copyText, saveFile, hidePreview, hidePreviewSoon, showPreview, undo,
  textHtml, claudeHtml, inlineHtml, viewHtml, refsIn, normClaude,
  eqTex: mathBlockTex, textToEq, eqHtml: (src) => km(mathBlockTex(src), true), eqToText, // a formula as stored in an equation block → LaTeX / HTML / "$ … $"
  eqOk: (tex) => { try { katex.__parse(tex, { macros: Object.assign({}, KMAC), strict: false, throwOnError: true }); return true; } catch (e) { return false; } },
  noteTex: (src) => inl(String(src || '').replace(/@\[[^\]]+\]/g, ''), {}), texPre: TEX_PRE, plainTex: kmacPlain,
  ordered, blocksOf: async (id) => (await Store.blocksOf(id)).sort((a, b) => a.pos - b.pos), notesForAI,
  // the open note's blocks once they are loaded (null if another note was opened meanwhile)
  ready: (id) => new Promise(res => { const t = () => state.docId !== id ? res(null) : state.loadedDoc ? res(ordered()) : setTimeout(t, 40); t(); }),
  courseDocs: (course) => liveDocs().filter(d => (d.course || '') === (course || '')).sort((a, b) => (a.created || '').localeCompare(b.created || '')),
  openDoc, jumpTo, setNoteView: (v) => setNoteView(v), touchDoc,
  setField: (f) => { state.field = f; }, // the toolbar's B / I / highlight act on this field
  pushUndo: (label, run) => { state.undo.push({ label, doc: state.docId, run }); if (state.undo.length > 200) state.undo.shift(); state.redo = []; }, // run(-1) undoes, run(1) redoes
  study: StudyDB,                        // get / put / watch docs/<note>/study/<key>
  getSample, parseJSONReply, aiErr: studyErr,
  visual: (host, o) => new VisLoop(host, o).mount()
});
boot();
})();
