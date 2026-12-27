/* Lecture Notebook — web edition.
   On claude.ai the notebook runs inside an artifact that provides a database, file storage, downloads, Claude and Google Drive.
   On an ordinary website this script stands in for them:
     • notes are kept on this device in the browser's database (IndexedDB) and stay in sync between open tabs;
     • pictures and PDFs are stored there too;
     • AI features use the visitor's own API key for Claude (Anthropic) or OpenAI (kept only in this browser, sent only to that provider);
     • Google Drive backup uses the visitor's own Google sign-in (access only to the files this app creates);
     • ⋯ › Settings connects both; "Back up notebook" / "Restore from backup" move everything as one file. */
(function () {
  'use strict';
  if (window.claude) return; // running on claude.ai: use the real thing
  const DBN = 'lecture-notebook';
  const W = window.__web = { version: 2 };
  const CFG = window.NB_CONFIG || {};
  const ls = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} } };
  const escH = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // The App Store app (app/) is this same page with a small Swift part, for what a web view can't do itself: saving a file, printing, Google sign-in.
  const cap = window.Capacitor, native = !!(cap && cap.isNativePlatform && cap.isNativePlatform()), nat = (method, o) => cap.nativePromise('Notebook', method, o || {});
  W.app = native;
  if (native) window.print = () => { nat('print').catch(() => {}); };
  // The website opens without a connection once it has been open with one (sw.js); on localhost only with ?sw, so tests always see the files as they are
  else if ('serviceWorker' in navigator && (location.protocol === 'https:' || /[?&]sw\b/.test(location.search))) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  let idb = null; const mem = new Map(), kids = new Map(), blobs = new Map(), urls = new Map();
  const freeze = (v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k in v) if (k !== 'strokes') freeze(v[k]); /* strokes: up to a million, and copied before use */ } return v; };
  const parent = (p) => p.slice(0, p.lastIndexOf('/'));
  const index = (p, on) => { const c = parent(p); let s = kids.get(c); if (!s) kids.set(c, s = new Set()); if (on) s.add(p); else s.delete(p); };

  // ---------------------------------------------------------------- IndexedDB
  const openIdb = () => new Promise((res, rej) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs'); if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked')); });
  const loadAll = () => new Promise(res => {
    const tx = idb.transaction(['docs', 'blobs'], 'readonly');
    const ds = tx.objectStore('docs'), ak = ds.getAllKeys(), a = ds.getAll(); a.onsuccess = () => a.result.forEach((v, i) => { const k = ak.result[i]; mem.set(k, freeze(v)); index(k, true); });
    const b = tx.objectStore('blobs').openCursor(); b.onsuccess = () => { const c = b.result; if (c) { blobs.set(c.key, c.value); c.continue(); } };
    tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res();
  });
  let hold = null, over = false; // while a backup is being restored, saves wait (after it the page reloads); over: another tab has restored one, so nothing old is saved here any more
  const put = (store, k, v) => over ? Promise.resolve() : hold ? hold.then(() => put(store, k, v)) : new Promise((res, rej) => {
    if (!idb) return res();
    const tx = idb.transaction(store, 'readwrite'); const os = tx.objectStore(store); if (v === undefined) os.delete(k); else os.put(v, k); if (tx.commit) tx.commit(); // (now, so a page that closes right after it still keeps it)
    tx.oncomplete = () => res(); const fail = () => rej({ code: tx.error && tx.error.name === 'QuotaExceededError' ? 'quota_exceeded' : 'upstream_error', message: String(tx.error || 'write failed') }); tx.onerror = fail; tx.onabort = fail;
  });
  let ready = null;
  const init = () => ready || (ready = (async () => {
    idb = await openIdb(); await loadAll();
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch (e) {}
    if (![...mem.keys()].some(k => /^docs\/[^/]+$/.test(k))) await seed();
  })());

  // ---------------------------------------------------------------- the database the notebook expects (get / set / delete / live listeners)
  const snaps = new Map();
  const docSnap = (p) => { const v = mem.get(p); let s = snaps.get(p); if (!s || s._v !== v) { s = { id: p.slice(p.lastIndexOf('/') + 1), exists: v !== undefined, data: () => v, metadata: { fromCache: false, hasPendingWrites: false }, _v: v }; snaps.set(p, s); } return s; };
  const colSnap = (col) => { const docs = [...(kids.get(col) || [])].map(docSnap); return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: { fromCache: false, hasPendingWrites: false } }; };
  const subs = new Map(), due = new Set(); let queued = false;
  const notify = (col) => { due.add(col); if (queued) return; queued = true; queueMicrotask(() => { queued = false; const cols = [...due]; due.clear(); for (const c of cols) { const cbs = subs.get(c); if (!cbs || !cbs.size) continue; const s = colSnap(c); for (const cb of [...cbs]) { try { cb(s); } catch (e) { console.error(e); } } } }); };
  const apply = (p, v) => { if (v === undefined) { mem.delete(p); index(p, false); } else { mem.set(p, freeze(v)); index(p, true); } notify(parent(p)); };
  const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel(DBN) : null; // other tabs of the notebook see changes at once
  const tell = (m) => { if (bc && !over) bc.postMessage(m); };
  if (bc) bc.onmessage = (e) => { const m = e.data || {}; if (m.flush && window.__nbFlush) window.__nbFlush(); if (m.p) apply(m.p, m.v); if (m.blob) { blobs.set(m.blob, m.data); } if (m.reload) { over = true; Promise.resolve(window.__nbFlush && window.__nbFlush()).finally(() => location.reload()); } };
  const db = {
    doc: (p) => ({
      async get() { await init(); return docSnap(p); },
      // (after the write finishes, listeners hear about it again: the notebook skips blocks while their save is in flight)
      async set(body) { await init(); const v = JSON.parse(JSON.stringify(body)); apply(p, v); await put('docs', p, v); tell({ p, v }); setTimeout(() => notify(parent(p)), 0); },
      async delete() { await init(); apply(p, undefined); await put('docs', p, undefined); tell({ p, v: undefined }); setTimeout(() => notify(parent(p)), 0); },
    }),
    collection: (col) => ({
      onSnapshot(cb) { let s = subs.get(col); if (!s) subs.set(col, s = new Set()); s.add(cb); init().then(() => { if (s.has(cb)) cb(colSnap(col)); }, () => {}); return () => s.delete(cb); },
      async get() { await init(); return colSnap(col); },
    }),
  };

  // ---------------------------------------------------------------- pictures and PDFs
  window.__blobURL = (id) => { const b = blobs.get(id); if (!b) return null; let u = urls.get(id); if (!u) { u = URL.createObjectURL(b); urls.set(id, u); } return u; };
  const hexId = () => { const a = new Uint8Array(16); crypto.getRandomValues(a); return [...a].map(x => x.toString(16).padStart(2, '0')).join(''); };
  const assets = {
    // like claude.ai's listing: every stored file with its size and type
    async list() { await init(); const out = []; for (const [id, b] of blobs) out.push({ id, url: '/_blob/' + id, contentType: b.type || '', sizeBytes: b.size, createdAt: '' }); return { assets: out, usage: { files: out.length, bytes: out.reduce((x, a) => x + a.sizeBytes, 0) } }; },
    async upload(blob, o) { await init(); const id = hexId(); const b = (o && o.type && blob.type !== o.type) ? new Blob([blob], { type: o.type }) : blob; blobs.set(id, b); await put('blobs', id, b); if (bc) bc.postMessage({ blob: id, data: b }); return { id, url: window.__blobURL(id), sizeBytes: b.size, contentType: b.type }; },
    async delete(id) { await init(); if (!blobs.has(id)) return; blobs.delete(id); const u = urls.get(id); if (u) { urls.delete(id); URL.revokeObjectURL(u); } await put('blobs', id, undefined); },
  };

  // ---------------------------------------------------------------- downloads
  const saveFile = (filename, data, type) => { const b = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = filename || 'download'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  // in the app: handed over in pieces (a backup can be large), then the system's own Save / Share sheet
  const nativeSave = async (name, data, type) => {
    const b = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }), N = 3 << 20; let done;
    for (let i = 0; i === 0 || i < b.size; i += N) done = await nat('save', { name: name || 'download', data: await b64(b.slice(i, i + N)), first: i === 0, last: i + N >= b.size });
    if (!done || !done.saved) throw { code: 'declined' };
  };
  const downloads = { async save(r) { if (native) await nativeSave(r.filename, r.data, r.type); else saveFile(r.filename, r.data, r.type); return { status: 'saved' }; } };
  const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  const fromB64 = (s) => { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };

  // ---------------------------------------------------------------- AI: Claude (Anthropic) or OpenAI, with the visitor's own API key
  // Each provider keeps its own key and model in this browser; the key is sent only to that provider's API.
  const PROV = 'nb.web.provider';
  const P = {
    anthropic: { name: 'Claude', co: 'Anthropic', key: 'nb.web.anthropicKey', model: 'nb.web.model', def: 'claude-opus-5-5', ph: 'sk-ant-…' },
    openai: { name: 'OpenAI', co: 'OpenAI', key: 'nb.web.openaiKey', model: 'nb.web.oaModel', def: '', ph: 'sk-…',
      oa: true, base: 'https://api.openai.com/v1/', auth: (k) => ({ Authorization: 'Bearer ' + k }) },
    // Harvard's HUIT API Portal: OpenAI behind Harvard's gateway (the free Community Developer tier included). The portal shows
    // a Key and a Secret for your app; requests carry the Key in an "api-key" header (the Secret isn't used).
    harvard: { name: 'Harvard OpenAI', co: 'Harvard’s HUIT API gateway', key: 'nb.web.huitKey', model: 'nb.web.huitModel', def: '', ph: 'The Key from the HUIT API Portal (not the Secret)',
      oa: true, get base() { return huitBase(); }, auth: (k) => ({ 'api-key': k }),
      fallbackModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      prefer: ['gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'] }, // inexpensive defaults: the community product has $10 a month
  };
  // Harvard's address (v1 was retired on 10/1/26); Settings › AI › Gateway address can point it elsewhere
  // (e.g. the Community Developer product's own address, or a relay that lets web pages call it)
  // the free "OpenAI for Community Developers" product ($10/month, FAS & HUIT); pay-as-you-go OpenAI Direct is …/ais-openai-direct/v2
  const normBase = (u) => { u = String(u || '').trim().replace(/\/+(chat\/completions|models)\/?$/, ''); return u ? u.replace(/\/*$/, '/') : ''; };
  // this site's relay (config.js) if it has one — Harvard's gateway itself refuses calls from web pages
  const HUIT_DEFAULT = normBase(CFG.harvardRelay) || 'https://go.apis.huit.harvard.edu/ais-openai-direct-comdev/v2/';
  function huitBase() { return normBase(ls.get('nb.web.huitBase')) || HUIT_DEFAULT; }
  const provider = () => { const v = ls.get(PROV); return P[v] ? v : 'anthropic'; };
  const getKey = (pv) => ls.get(P[pv || provider()].key);
  const chosenModel = (pv) => ls.get(P[pv || provider()].model) || P[pv || provider()].def;
  const API = 'https://api.anthropic.com/v1/';
  const hdrs = (key, beta) => Object.assign({ 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json', 'anthropic-dangerous-direct-browser-access': 'true' }, beta ? { 'anthropic-beta': beta } : {});
  const oaHdrs = (pv, key) => Object.assign({ 'content-type': 'application/json' }, P[pv].auth(key));
  // the gateway's "this key may not use this" (e.g. access to the OpenAI API not approved yet)
  // Harvard's gateway sends its "no" without the header that lets a web page read it, so a refusal looks like a network error
  const GW_MSG = 'Harvard’s gateway doesn’t accept calls from web pages, so this page can’t reach it directly. Set up the small relay described in the README (“Harvard relay”) and paste its address under ⋯ › Settings → Harvard OpenAI → Gateway address.';
  const gwDenied = (t) => /Invalid ApiKey|FailedToResolveAPIKey|InvalidApiKeyForGivenResource|not approved/i.test(t || '');
  // models that answer chat (not speech, images, embeddings, search…); dated snapshots left out to keep the list short
  const OA_CHAT = (id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|tts|transcribe|search|image|embedding|instruct|codex|moderation|computer-use|-\d{4}-\d{2}-\d{2}$)/.test(id);
  async function listModels(pv, key) {
    if (P[pv].oa) {
      let r; try { r = await fetch(P[pv].base + 'models', { headers: oaHdrs(pv, key) }); } catch (e) { if (!P[pv].fallbackModels) throw { code: 'network' }; r = { ok: false, status: 0, text: async () => '' }; } // (Harvard: an unreadable refusal — check with a chat request below)
      if (r.ok) { const j = await r.json().catch(() => ({})); const ms = (j.data || []).filter(m => OA_CHAT(m.id)).sort((a, b) => (b.created || 0) - (a.created || 0)).map(m => ({ id: m.id, name: m.id })); if (ms.length || !P[pv].fallbackModels) return ms; }
      const t = r.ok ? '' : await r.text().catch(() => '');
      if (!P[pv].fallbackModels) throw { code: r.status === 401 || r.status === 403 ? 'bad_key' : 'upstream_error', status: r.status, message: t };
      // a gateway that doesn't list models: check the key with a one-word answer instead, then offer the usual models
      const m0 = P[pv].fallbackModels[0];
      let c; try { c = await fetch(P[pv].base + 'chat/completions', { method: 'POST', headers: oaHdrs(pv, key), body: JSON.stringify({ model: m0, messages: [{ role: 'user', content: 'Reply with OK.' }], max_completion_tokens: 5 }) }); } catch (e) { throw { code: navigator.onLine === false ? 'network' : 'gw_opaque' }; }
      if (!c.ok) { const ct = await c.text().catch(() => ''); throw { code: c.status === 401 || c.status === 403 ? 'bad_key' : 'upstream_error', status: c.status, message: ct, gw: gwDenied(ct) }; }
      return P[pv].fallbackModels.map(id => ({ id, name: id }));
    }
    let r; try { r = await fetch(API + 'models?limit=100', { headers: hdrs(key) }); } catch (e) { throw { code: 'network' }; }
    if (!r.ok) throw { code: r.status === 401 || r.status === 403 ? 'bad_key' : 'upstream_error', status: r.status, message: await r.text().catch(() => '') };
    const j = await r.json(); return (j.data || []).map(m => ({ id: m.id, name: m.display_name || m.id }));
  }
  const pickDefault = (pv, ms) => P[pv].oa
    ? ((P[pv].prefer || []).find(id => ms.some(m => m.id === id))) || ((ms.find(m => /^gpt-\d/.test(m.id) && !/mini|nano/.test(m.id)) || ms.find(m => /^gpt-\d/.test(m.id)) || ms[0] || {}).id || '')
    : ((ms.find(m => m.id === P.anthropic.def) || ms.find(m => /opus/i.test(m.id)) || ms.find(m => /sonnet/i.test(m.id)) || ms[0] || {}).id || P.anthropic.def);
  const TIER_EFFORT = { quick: 'low', default: 'medium', complex: 'high' };
  // Settings › AI › Effort: 'auto' = by task (quick look-ups low, answers medium, big jobs high); otherwise this for every answer
  // (the handwriting / PDF conversion dialogs have their own model + effort pickers, which win when they're used)
  const EFF = 'nb.web.effort';
  const effortChoices = (pv) => [['auto', 'Automatic (by task)'], ['low', 'Low — fastest, cheapest'], ['medium', 'Medium'], ['high', 'High — most careful']].concat(P[pv].oa ? [] : [['xhigh', 'Extra high'], ['max', 'Max — slowest, costliest']]);
  const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  const noKey = () => ({ code: 'not_granted', webMsg: 'Connect an AI first: ⋯ › Settings (Claude or OpenAI, with your own API key).' });
  const plainMsgs = (input) => (typeof input === 'string' ? [{ role: 'user', content: input }] : input).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.content || '') }));
  // read a streamed (server-sent events) answer; onData gets each event's JSON
  async function readSSE(r, onData) {
    const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
    for (;;) { const { value, done } = await rd.read(); if (done) break; buf += dec.decode(value, { stream: true }); let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); if (!line.startsWith('data:')) continue; const s = line.slice(5).trim(); if (!s || s === '[DONE]') continue; let d; try { d = JSON.parse(s); } catch (e) { continue; } onData(d); } }
  }
  const post = async (url, headers, body, o, who) => {
    let r; try { r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: o.signal }); }
    catch (e) { if (e && e.name === 'AbortError') throw { code: 'aborted' }; throw { code: 'upstream_error', webMsg: who === P.harvard.name && navigator.onLine !== false ? GW_MSG : 'Couldn’t reach ' + who + ' — check your connection.' }; }
    if (!r.ok) { const t = await r.text().catch(() => ''); throw { status: r.status, body: t }; }
    return r;
  };
  // ---- Claude (Messages API)
  async function streamClaude(key, body, beta, o) {
    const r = await post(API + 'messages', hdrs(key, beta), body, o, 'Claude'); let text = '', stop = '';
    await readSSE(r, (d) => {
      if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') { text += d.delta.text; if (o.onText) { try { o.onText({ text, delta: d.delta.text }); } catch (e) {} } }
      else if (d.type === 'message_delta' && d.delta && d.delta.stop_reason) stop = d.delta.stop_reason;
      else if (d.type === 'error') throw { code: (d.error && d.error.type) === 'overloaded_error' ? 'rate_limited' : 'upstream_error', message: (d.error && d.error.message) || '' };
    });
    return { text, stop };
  }
  async function sampleClaude(key, input, o, effort) {
    const chosen = chosenModel('anthropic');
    const msgs = plainMsgs(input).map(m => ({ role: m.role, content: [{ type: 'text', text: m.text }] }));
    if (o.images && o.images.length) { const last = msgs.filter(m => m.role === 'user').pop(); for (const im of [...o.images].reverse()) { if (!(im instanceof Blob)) continue; last.content.unshift({ type: 'image', source: { type: 'base64', media_type: IMG_TYPES.includes(im.type) ? im.type : 'image/png', data: await b64(im) } }); } }
    // try: the requested model with effort + server-side fallback on refusals → the same without the extras → your chosen model
    const plans = [];
    for (const model of [...new Set([/^claude-/.test(o.model || '') ? o.model : chosen, chosen])]) {
      plans.push({ body: { model, max_tokens: 32000, stream: true, messages: msgs, output_config: { effort }, fallbacks: 'default' }, beta: 'server-side-fallback-2026-07-01' });
      plans.push({ body: { model, max_tokens: 32000, stream: true, messages: msgs } });
    }
    let last = null;
    for (const p of plans) {
      try {
        const r = await streamClaude(key, p.body, p.beta, o);
        if (r.stop === 'refusal' && !r.text.trim()) throw { code: 'upstream_error', webMsg: 'Claude declined to answer this one.' };
        return { text: r.text, truncated: r.stop === 'max_tokens', modelApplied: p.body.model };
      } catch (e) {
        if (!e || e.status == null) throw e;
        last = e; const t = String(e.body || '');
        if (e.status === 401 || e.status === 403) { ls.set(P.anthropic.key, ''); throw { code: 'not_granted', webMsg: 'Your Anthropic API key was not accepted — reconnect in ⋯ › Settings.' }; }
        if (e.status === 429 || e.status === 529) throw { code: 'rate_limited', message: t };
        if (e.status === 400 && /credit balance|billing/i.test(t)) throw { code: 'upstream_error', webMsg: 'Your Anthropic account is out of credit — add credit at console.anthropic.com.' };
        if (e.status === 400 || e.status === 404) continue; // a model or option this account can't use: try the next plan
        throw { code: 'upstream_error', message: t };
      }
    }
    throw { code: 'upstream_error', message: last && last.body };
  }
  // ---- OpenAI (Chat Completions API)
  async function streamOA(pv, key, body, o) {
    const r = await post(P[pv].base + 'chat/completions', oaHdrs(pv, key), body, o, P[pv].name); let text = '', stop = '';
    await readSSE(r, (d) => {
      if (d.error) throw { code: 'upstream_error', message: d.error.message || '' };
      const c = d.choices && d.choices[0]; if (!c) return;
      const t = c.delta && c.delta.content; if (t) { text += t; if (o.onText) { try { o.onText({ text, delta: t }); } catch (e) {} } }
      if (c.finish_reason) stop = c.finish_reason;
    });
    return { text, stop };
  }
  async function sampleOA(pv, key, input, o, effort) {
    const PV = P[pv], keyBad = { code: 'not_granted', webMsg: pv === 'harvard' ? 'Harvard’s gateway didn’t accept that key — paste the Key (not the Secret) in ⋯ › Settings, and check the portal shows your app’s OpenAI access as approved.' : 'Your OpenAI API key was not accepted — reconnect in ⋯ › Settings.' };
    let chosen = chosenModel(pv);
    if (!chosen) { try { chosen = pickDefault(pv, await listModels(pv, key)); if (chosen) ls.set(PV.model, chosen); } catch (e) { if (e.code === 'bad_key') throw keyBad; throw { code: 'upstream_error', webMsg: 'Couldn’t reach ' + PV.co + ' — check your connection.' }; } }
    const msgs = plainMsgs(input).map(m => ({ role: m.role, content: m.text }));
    if (o.images && o.images.length) { const last = msgs.filter(m => m.role === 'user').pop(); const parts = [{ type: 'text', text: last.content }]; for (const im of o.images) { if (!(im instanceof Blob)) continue; parts.push({ type: 'image_url', image_url: { url: 'data:' + (IMG_TYPES.includes(im.type) ? im.type : 'image/png') + ';base64,' + (await b64(im)) } }); } last.content = parts; }
    const re = effort === 'xhigh' || effort === 'max' ? 'high' : effort;
    // try: your model with reasoning effort (reasoning models) → without it (other chat models) → with a smaller length limit → no limit
    const plans = [
      { model: chosen, stream: true, messages: msgs, max_completion_tokens: 32000, reasoning_effort: re },
      { model: chosen, stream: true, messages: msgs, max_completion_tokens: 32000 },
      { model: chosen, stream: true, messages: msgs, max_completion_tokens: 16000 },
      { model: chosen, stream: true, messages: msgs },
    ];
    let last = null;
    for (const body of plans) {
      try {
        const r = await streamOA(pv, key, body, o);
        return { text: r.text, truncated: r.stop === 'length', modelApplied: chosen };
      } catch (e) {
        if (!e || e.status == null) throw e;
        last = e; const t = String(e.body || '');
        if (e.status === 401 || e.status === 403) { if (pv !== 'harvard') ls.set(PV.key, ''); throw keyBad; }
        if (e.status === 429 && /insufficient_quota|billing|quota/i.test(t)) throw { code: 'upstream_error', webMsg: pv === 'harvard' ? 'You’ve used up this period’s allowance on Harvard’s OpenAI access (the Community Developer tier is about $10 a month) — try again later.' : 'Your OpenAI account is out of credit — add credit at platform.openai.com.' };
        if (e.status === 429) throw { code: 'rate_limited', message: t };
        if (e.status === 404 && /model/i.test(t)) { ls.set(PV.model, ''); throw { code: 'upstream_error', webMsg: 'That model isn’t available to your key — pick another in ⋯ › Settings.' }; }
        if (e.status === 400) continue; // an option this model doesn't take: try the next plan
        throw { code: 'upstream_error', message: t };
      }
    }
    throw { code: 'upstream_error', message: last && last.body };
  }
  // the App Store asks for a clear yes before anything is sent to an AI company: once for each
  const aiOk = async (pv) => { const k = 'nb.web.aiOk.' + pv; if (!native || ls.get(k)) return; if (!await ask('Send to ' + P[pv].co + '? Each time you ask, the notes, pictures and PDFs you ask about go there.', 'Allow')) throw { code: 'declined', webMsg: 'Nothing was sent.' }; ls.set(k, '1'); };
  async function sample(input, o) {
    input = window.AnnCore.explicitTex(input); // formulas typed in short forms go to Claude as LaTeX
    o = o || {};
    const pv = provider(), key = getKey(pv); if (!key) throw noKey(); await aiOk(pv);
    const LV = ['low', 'medium', 'high', 'xhigh', 'max'], pref = ls.get(EFF);
    const effort = LV.includes(o.effort) ? o.effort : LV.includes(pref) ? pref : (TIER_EFFORT[o.modelTier] || 'medium');
    return P[pv].oa ? sampleOA(pv, key, input, o, effort) : sampleClaude(key, input, o, effort);
  }
  // the notebook's own "Model" pickers (e.g. handwriting → typed notes) list Claude models; with OpenAI they use your OpenAI model
  W.aiModels = () => { const pv = provider(); return P[pv].oa ? [['', 'Your ' + P[pv].name + ' model (' + (chosenModel(pv) || 'set in ⋯ › Settings') + ')']] : null; };
  sample.limits = async () => ({ maxInputBytes: 30000000, images: { maxPerCall: 20, maxBytes: 5 * 1024 * 1024, mediaTypes: IMG_TYPES }, modelTiers: ['quick', 'default', 'complex'] });
  sample.json = async (input, o) => { const r = await sample(input, o); const t = r.text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''); try { return JSON.parse(t); } catch (e) { throw { code: 'invalid_json', text: r.text }; } };

  // ---------------------------------------------------------------- Google Drive, with the visitor's own Google sign-in
  // Scope drive.file: the app sees only files it created (its backup folder), nothing else in the visitor's Drive.
  const GID = 'nb.web.gClientId', GTOK = 'nb.web.gTok', GON = 'nb.web.gOn';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const clientId = () => native ? CFG.googleIosClientId || '' : ls.get(GID) || CFG.googleClientId || '';
  let tok = null; try { tok = JSON.parse(ls.get(GTOK) || 'null'); } catch (e) {}
  const tokOk = () => tok && tok.t && Date.now() < tok.exp - 60000;
  let gis = null;
  const loadGis = () => gis || (gis = new Promise((res, rej) => { if (window.google && google.accounts && google.accounts.oauth2) return res(); const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = () => res(); sc.onerror = () => { gis = null; rej({ code: 'server_unavailable', webMsg: 'Couldn’t load Google sign-in — check your connection or ad blocker.' }); }; document.head.appendChild(sc); }));
  if (!native && clientId() && ls.get(GON)) loadGis().catch(() => {}); // ready before the first click, so the sign-in pop-up isn't blocked
  const needSignIn = { code: 'approval_required', webMsg: 'Click the cloud to sign in to Google again.' };
  function signIn(interactive) {
    if (tokOk()) return Promise.resolve(tok.t);
    if (!clientId()) return Promise.reject({ code: 'server_not_connected', webMsg: 'Google Drive isn’t set up on this site — see ⋯ › Settings.' });
    const active = interactive || (navigator.userActivation ? navigator.userActivation.isActive : false);
    if (native) return nat('google', { clientId: clientId(), scope: SCOPE, ask: !!active }).then(r => { // (Google refuses its sign-in page inside an app: the system's own sheet shows it, and later tokens come without asking)
      tok = { t: r.token, exp: Date.now() + (+r.expires || 3600) * 1000 }; ls.set(GTOK, JSON.stringify(tok)); ls.set(GON, '1'); return tok.t;
    }, (e) => { throw e && e.code === 'SIGN_IN' ? needSignIn : e && e.code === 'OFFLINE' ? { code: 'server_unavailable', retryable: true, webMsg: 'You’re offline.' } : { code: 'not_granted', webMsg: 'Google Drive access wasn’t granted.' }; });
    if (!active) return Promise.reject(needSignIn); // a sign-in window may only open from a click
    return loadGis().then(() => new Promise((res, rej) => {
      const tc = google.accounts.oauth2.initTokenClient({
        client_id: clientId(), scope: SCOPE,
        callback: (r) => { if (!r || r.error || !r.access_token) return rej({ code: 'not_granted', webMsg: 'Google Drive access wasn’t granted' + (r && r.error && r.error !== 'access_denied' ? ' (' + r.error + ')' : '') + '.' });
          if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) return rej({ code: 'not_granted', webMsg: 'Tick “See, edit, create and delete only the specific Google Drive files you use with this app” to use Drive backup.' });
          tok = { t: r.access_token, exp: Date.now() + (+r.expires_in || 3600) * 1000 }; ls.set(GTOK, JSON.stringify(tok)); ls.set(GON, '1'); res(tok.t); },
        error_callback: (e) => rej({ code: 'not_granted', webMsg: e && e.type === 'popup_failed_to_open' ? 'The Google sign-in window was blocked — allow pop-ups for this site and try again.' : 'The Google window closed before access was granted. If it showed “Access blocked”, the error code at the bottom of that page says what to fix (origin_mismatch, access_denied, admin_policy_enforced…) — see “Google Drive → If sign-in fails” in the README.' }),
      });
      tc.requestAccessToken({ prompt: ls.get(GON) ? '' : 'consent' });
    }));
  }
  async function gfetch(url, opt) {
    const t = await signIn(false);
    const r = await fetch(url, Object.assign({}, opt, { headers: Object.assign({ Authorization: 'Bearer ' + t }, (opt && opt.headers) || {}) }));
    if (r.status === 401) { tok = null; ls.set(GTOK, ''); throw needSignIn; }
    if (r.status === 429 || r.status >= 500) throw { code: 'rate_limited', retryable: true, retryAfterMs: 5000 };
    if (!r.ok) { const m = await r.text().catch(() => ''); throw { code: 'tool_error', message: m.slice(0, 300), webMsg: r.status === 403 && /storageQuota/i.test(m) ? 'Your Google Drive is full.' : undefined }; }
    return r;
  }
  const GD = 'https://www.googleapis.com/drive/v3/files', GU = 'https://www.googleapis.com/upload/drive/v3/files';
  const FOLDER = 'application/vnd.google-apps.folder';
  const asFile = (f) => f && { id: f.id, title: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime, createdTime: f.createdTime, viewUrl: f.webViewLink };
  // the notebook speaks the Drive connector's query words (title, parentId); Drive's API calls them name and parents
  const q3 = (q) => String(q || '').replace(/\btitle\s*=/g, 'name =').replace(/parentId\s*=\s*'([^']+)'/g, "'$1' in parents");
  const tools = {
    async search_files(i) {
      const u = new URL(GD); u.searchParams.set('q', q3(i.query)); u.searchParams.set('pageSize', String(i.pageSize || 100)); u.searchParams.set('spaces', 'drive');
      u.searchParams.set('fields', 'nextPageToken,files(id,name,mimeType,modifiedTime,createdTime,webViewLink)'); if (i.pageToken) u.searchParams.set('pageToken', i.pageToken);
      const j = await (await gfetch(u.toString())).json(); return { files: (j.files || []).map(asFile), nextPageToken: j.nextPageToken || null };
    },
    async create_file(i) {
      const meta = { name: i.title }; if (i.parentId) meta.parents = [i.parentId];
      if (i.mimeType === FOLDER || i.contentMimeType === FOLDER) { meta.mimeType = FOLDER; return asFile(await (await gfetch(GD + '?fields=id,name,mimeType,modifiedTime,webViewLink', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(meta) })).json()); }
      const type = i.contentMimeType || 'application/octet-stream';
      const data = i.textContent != null ? new Blob([i.textContent], { type }) : new Blob([fromB64(i.base64Content || '')], { type });
      const bd = 'nb' + hexId();
      const body = new Blob(['--' + bd + '\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\ncontent-type: ' + type + '\r\n\r\n', data, '\r\n--' + bd + '--']);
      return asFile(await (await gfetch(GU + '?uploadType=multipart&fields=id,name,mimeType,modifiedTime,webViewLink', { method: 'POST', headers: { 'content-type': 'multipart/related; boundary=' + bd }, body })).json());
    },
    async download_file_content(i) { const r = await gfetch(GD + '/' + encodeURIComponent(i.fileId) + '?alt=media'); const b = await r.blob(); return { content: await b64(b), mimeType: (r.headers.get('content-type') || b.type || '').split(';')[0] }; },
    async trash_file(i) { await gfetch(GD + '/' + encodeURIComponent(i.fileId), { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); return { ok: true }; },
  };
  const mcp = {
    hidden: () => !clientId() || !ls.get(GON), // the Drive button shows once Drive is connected
    async listTools() { return { fileArgs: false }; },
    async callTool(server, tool, input) { if (!tools[tool]) throw { code: 'not_in_manifest' }; return { payload: await tools[tool](input || {}) }; },
  };
  W.drive = { connected: () => !!ls.get(GON), signIn: () => signIn(true), clientId };
  W.driveDisconnect = async () => {
    if (native) await nat('googleOut').catch(() => {});
    try { if (tok && tok.t && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok.t, () => {}); } catch (e) {}
    tok = null; ls.set(GTOK, ''); ls.set(GON, '');
    const D = window.__nbDrive; if (D && D.cfg) { D.cfg.auto = false; D.cfg.folderId = null; D.cfg.imgFolderId = null; D.cfg.folderUrl = null; D.cfg.files = {}; D.cfg.images = {}; D.saveCfg(); D.status = 'off'; D.render(); }
  };

  // ---------------------------------------------------------------- dialogs (their own styles, so they work before the notebook loads)
  const dialog = (html) => { const d = document.createElement('div'); d.className = 'wdlg'; d.innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>'; document.body.appendChild(d); const from = document.activeElement;
    const close = () => { d.remove(); d.dispatchEvent(new Event('closed')); document.removeEventListener('keydown', esc, true); if (from && from.isConnected && from !== document.body) from.focus({ preventScroll: true }); };
    const esc = (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
      if (e.key === 'Tab') { const f = [...d.querySelectorAll('a[href],button,input,select,textarea,summary')].filter(x => !x.disabled && x.getClientRects().length); if (!f.length) return; const i = f.indexOf(document.activeElement); if (i < 0 || (e.shiftKey ? i === 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } // Tab stays in the dialog
    };
    document.addEventListener('keydown', esc, true); d.addEventListener('mousedown', e => { if (e.target === d) close(); }); d.close = close; return d; };

  // light or dark: the device's choice unless Settings says otherwise (set before anything is drawn)
  const THEME = 'nb.theme', applyTheme = () => { const t = ls.get(THEME); if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
  applyTheme();
  // Settings: AI, backup and appearance on one page
  W.settings = (focus) => {
    const pv = provider(), PV = P[pv], hasKey = !!getKey(pv), D = window.__nbDrive, gOn = !!ls.get(GON), cid = clientId();
    if (cid && !native) loadGis().catch(() => {}); // loaded before the Connect click, so the sign-in pop-up opens straight from it
    const L = (u, t) => '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>';
    const howTo = pv === 'anthropic' ? ['Sign in at ' + L('https://console.anthropic.com/', 'console.anthropic.com') + ' and add a little credit under Billing. A Claude subscription can’t be used here.', 'Under API keys, create a key and copy it.']
      : pv === 'openai' ? ['Sign in at ' + L('https://platform.openai.com/', 'platform.openai.com') + ' and add a little credit under Billing. A ChatGPT subscription can’t be used here.', 'Under API keys, create a secret key and copy it.']
      : ['Sign in to the ' + L('https://portal.apis.huit.harvard.edu/', 'HUIT API Portal') + ' with HarvardKey and register an app with OpenAI for Community Developers (free, $10 a month).', 'Open the app’s API keys and copy the Key, not the Secret.'];
    if (native) howTo[0] = howTo[0].replace(/ and add a little credit under Billing\..*/, '.'); // (no talk of paying elsewhere in an App Store app)
    const status = (on, t, k) => '<span class="st' + (on ? ' on' : '') + '" ' + k + '>' + t + '</span>';
    const keyIn = '<input data-k="key" type="password" placeholder="' + PV.ph + '" autocomplete="off" spellcheck="false" value="' + (hasKey ? '••••••••••••' : '') + '" aria-label="' + PV.co + ' API key">';
    const gateway = pv === 'harvard' ? '<label>Gateway address<input data-k="hbase" spellcheck="false" placeholder="' + HUIT_DEFAULT + '" value="' + escH(ls.get('nb.web.huitBase')) + '"></label><small>' + (CFG.harvardRelay ? 'Leave this empty unless you use another Harvard product or your own relay.' : 'Harvard doesn’t accept calls from web pages, so paste your relay’s address (see “Harvard relay” in the README).') + '</small>' : '';
    const modelRow = '<div class="g2"><label>Model<select data-k="model" aria-label="Model">' + (chosenModel(pv) ? '<option value="' + escH(chosenModel(pv)) + '">' + escH(chosenModel(pv)) + '</option>' : '<option value="">Chosen when you connect</option>') + '</select></label>' +
      '<label title="Higher thinks longer, answers more slowly and costs more">Effort<select data-k="effort" aria-label="Effort">' + (() => { const cur = ls.get(EFF) || 'auto', ch = effortChoices(pv), v = ch.some(c => c[0] === cur) ? cur : 'high'; return ch.map(([k, l]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + l + '</option>').join(''); })() + '</select></label></div>';
    const theme = ls.get(THEME) || '';
    const d = dialog(
      '<div class="wh"><h3>Settings</h3><button class="x" data-x="close" aria-label="Close">✕</button></div>' +
      '<section data-sec="ai"><h4>AI ' + status(hasKey, hasKey ? 'Connected' : 'Not connected', 'data-cst') + '</h4>' +
      '<div class="prov" role="radiogroup" aria-label="AI provider">' + ['anthropic', 'openai', 'harvard'].map(k => '<label><input type="radio" name="nbprov" value="' + k + '"' + (k === pv ? ' checked' : '') + '>' + (k === 'anthropic' ? 'Claude' : k === 'openai' ? 'OpenAI' : 'Harvard OpenAI') + '</label>').join('') + '</div>' +
      (hasKey ? modelRow + '<details class="sub"><summary>Change the key</summary>' + keyIn + gateway + '<div class="row"><button data-x="rmkey">Disconnect</button><button data-x="savekey">Save key</button></div></details>'
        : '<ol class="steps">' + howTo.map(x => '<li>' + x + '</li>').join('') + '<li>Paste it here. It is kept ' + (native ? 'on this device' : 'in this browser') + ' and sent only to ' + PV.co + '.</li></ol><div class="keyrow">' + keyIn + '<button class="go" data-x="savekey">Connect</button></div><details class="sub"><summary>Advanced</summary>' + modelRow + gateway + '</details>') +
      '<div class="msg" data-k="cmsg" role="status"></div></section>' +
      '<section data-sec="drive"><h4>' + (gOn ? 'Sync' : 'Backup') + ' ' + status(gOn, gOn ? 'Google Drive' : native ? 'This device only' : 'This browser only', 'data-gst') + '</h4>' +
      (gOn ? '' : '<p>' + (cid ? 'With Google, your notes are on all your devices. ' : '') + (native ? 'Deleting the app deletes your notes.' : 'Clearing this site’s data deletes your notes.') + '</p>') +
      (gOn ? '<p>The same notes on every device you sign in on. They are kept in “Lecture Notebook backups” in your Drive. PDFs don’t sync.</p>' : '') +
      (cid || native ? '' : '<p class="msg err">This site has no Google sign-in set up yet. Add a client ID under Advanced.</p>') +
      (gOn ? '<label class="ck"><input type="checkbox" data-k="auto"' + (D && D.cfg && D.cfg.auto ? ' checked' : '') + '> Sync as I write</label>' : '') +
      '<div class="row l">' + (gOn ? '<button data-x="gnow">Sync now</button><button data-x="gload">Load from Drive</button><button data-x="gout">Sign out</button>' : native && !cid ? '' : '<button data-x="gin"' + (cid ? '' : ' disabled') + '>' + (native ? 'Connect Google Drive' : 'Sign in with Google') + '</button>') + '<button data-x="backup">Save file</button><button data-x="restore">Restore file</button></div>' +
      '<div class="msg" data-k="gmsg" role="status"></div>' +
      (native ? '' : '<details class="sub"' + (cid ? '' : ' open') + '><summary>Advanced</summary><label>Google client ID<input data-k="cid" placeholder="1234-abc.apps.googleusercontent.com" spellcheck="false" value="' + escH(ls.get(GID)) + '"></label><small>' + (CFG.googleClientId ? 'Leave this empty to use the site’s own.' : 'See “Google Drive” in the README.') + '</small><div class="row"><button data-x="savecid">Save</button></div></details>') + '</section>' +
      '<section data-sec="look"><h4>Appearance</h4><div class="prov" role="radiogroup" aria-label="Appearance">' + [['', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => '<label><input type="radio" name="nbtheme" value="' + k + '"' + (k === theme ? ' checked' : '') + '>' + l + '</label>').join('') + '</div></section>');
    const $q = (k) => d.querySelector('[data-k="' + k + '"]');
    const inp = $q('key'), sel = $q('model'), cmsg = $q('cmsg'), gmsg = $q('gmsg');
    const say = (el, t, cls) => { el.className = 'msg' + (cls ? ' ' + cls : ''); el.textContent = t || ''; };
    const fillModels = (ms) => { const cur = ls.get(PV.model) || pickDefault(pv, ms); sel.innerHTML = ms.map(m => '<option value="' + escH(m.id) + '">' + escH(m.name) + (m.id === pickDefault(pv, ms) ? ' (recommended)' : '') + '</option>').join(''); sel.value = ms.some(m => m.id === cur) ? cur : pickDefault(pv, ms); };
    if (hasKey) listModels(pv, getKey(pv)).then(fillModels, () => {});
    inp.addEventListener('focus', () => { if (inp.value.startsWith('••')) inp.value = ''; });
    inp.addEventListener('blur', () => { if (!inp.value && hasKey) inp.value = '••••••••••••'; });
    d.addEventListener('click', async (e) => {
      const x = e.target.closest('[data-x]'); if (!x) return; const a = x.dataset.x;
      if (a === 'close') return d.close();
      if (a === 'rmkey') { ls.set(PV.key, ''); ls.set(PV.model, ''); d.close(); W.settings(); return; }
      if (a === 'savekey') {
        if (pv === 'harvard' && $q('hbase')) { const hb = $q('hbase').value.trim(); if (hb && !/^https:\/\/\S+$/.test(hb)) { say(cmsg, 'The gateway address should start with https://', 'err'); return; } ls.set('nb.web.huitBase', hb); }
        let k = inp.value.trim(); if (!k || k.startsWith('••')) k = getKey(pv); if (!k) { say(cmsg, 'Paste your ' + PV.co + ' API key first.', 'err'); inp.focus(); return; }
        if (pv === 'harvard' && /^sk-/.test(k)) { say(cmsg, 'That looks like an ' + (/^sk-ant-/.test(k) ? 'Anthropic' : 'OpenAI') + ' key. For Harvard, paste the Key from the HUIT API Portal, or choose ' + (/^sk-ant-/.test(k) ? 'Claude' : 'OpenAI') + ' above.', 'err'); return; }
        if (pv === 'openai' && /^sk-ant-/.test(k)) { say(cmsg, 'That looks like a Claude key. Choose Claude above, or paste an OpenAI key.', 'err'); return; }
        if (pv === 'anthropic' && /^sk-(proj-|svcacct-)/.test(k)) { say(cmsg, 'That looks like an OpenAI key. Choose OpenAI above, or paste a Claude key.', 'err'); return; }
        x.disabled = true; say(cmsg, 'Checking the key…');
        try { const ms = await listModels(pv, k); ls.set(PV.key, k); const keep = ms.some(m => m.id === sel.value) ? sel.value : ''; fillModels(ms); if (keep) sel.value = keep; ls.set(PV.model, sel.value || pickDefault(pv, ms));
          const nm = (sel.options[sel.selectedIndex] || {}).text; d.close(); W.settings(); const m2 = document.querySelector('.wdlg [data-k="cmsg"]'); if (m2) say(m2, 'Connected. Using ' + nm + '.', 'ok'); return; }
        catch (er) { say(cmsg, er.code === 'gw_opaque' ? GW_MSG : er.code === 'bad_key' ? (pv === 'harvard' ? 'Harvard’s gateway didn’t accept that key. Check you copied the Key (not the Secret), and that the portal shows your app’s OpenAI access as approved (not “Partially active”).' : 'That key was not accepted. Check it was copied in full.') : er.status === 429 ? 'Too many requests. Try again in a minute.' : er.status ? PV.co + ' isn’t answering. Try again.' : 'Couldn’t reach ' + PV.co + ' — check your connection.', 'err'); }
        x.disabled = false; return;
      }
      if (a === 'gin' || a === 'gnow' || a === 'gload') {
        x.disabled = true; say(gmsg, a === 'gin' ? 'Opening Google sign-in…' : '');
        try { await signIn(true); } catch (er) { x.disabled = false; say(gmsg, er.webMsg || 'Couldn’t sign in to Google.', 'err'); return; }
        const D2 = window.__nbDrive; if (D2) D2.render();
        if (a === 'gin') { d.close(); W.settings(); if (D2 && !D2.cfg.auto) { D2.setAuto(true); } return; }
        if (a === 'gload') { d.close(); if (D2) D2.openLoad(); return; }
        d.close(); if (D2) D2.backupAll(true); return;
      }
      if (a === 'gout') { await W.driveDisconnect(); d.close(); W.settings(); return; }
      if (a === 'savecid') { ls.set(GID, $q('cid').value.trim()); location.reload(); return; }
      if (a === 'backup') { d.close(); W.backup(); return; }
      if (a === 'restore') { d.close(); W.restore(); return; }
    });
    d.addEventListener('change', (e) => {
      if (e.target === $q('effort')) { ls.set(EFF, e.target.value === 'auto' ? '' : e.target.value); say(cmsg, 'Effort: ' + e.target.options[e.target.selectedIndex].text + '.', 'ok'); }
      if (e.target === sel && getKey(pv)) { ls.set(PV.model, sel.value); say(cmsg, 'Using ' + sel.options[sel.selectedIndex].text + '.', 'ok'); }
      if (e.target.name === 'nbtheme') { ls.set(THEME, e.target.value); applyTheme(); return; }
      if (e.target.name === 'nbprov') { ls.set(PROV, e.target.value); d.close(); W.applyAiName(); W.settings(); }
      if (e.target === $q('auto')) { const D2 = window.__nbDrive; if (D2) D2.setAuto(e.target.checked); }
    });
    setTimeout(() => { const s = focus && d.querySelector('[data-sec="' + focus + '"]'); if (s) s.scrollIntoView({ block: 'nearest' }); const f = focus === 'drive' ? d.querySelector('[data-x="gin"],[data-x="gnow"]') : d.querySelector('[name="nbprov"]:checked'); if (f && d.isConnected) f.focus({ preventScroll: true }); }, 30);
  };
  W.keyDialog = () => W.settings();

  // ---------------------------------------------------------------- the assistant's name follows the chosen provider
  // The notebook's buttons, menus and messages say “Claude”; with OpenAI (or Harvard's OpenAI) they say “GPT”.
  // Notes, comment text, chat messages and anything you type are never touched.
  const aiName = () => P[provider()].oa ? 'GPT' : 'Claude';
  const KEEP = '.view,.ed,textarea,input,select,[contenteditable="true"],.cb,.rb,.cq,.msg,.katex,pre,code,.wdlg,.ph';
  const NAME_RE = /\b(Claude|GPT)\b/g;
  function relabel(root) {
    const name = aiName(); if (!root) return;
    const fix = (t) => t.replace(NAME_RE, (m) => m === name ? m : name);
    if (root.nodeType === 3) { const el = root.parentElement; if (el && !el.closest(KEEP) && NAME_RE.test(root.data)) { NAME_RE.lastIndex = 0; const v = fix(root.data); if (v !== root.data) root.data = v; } NAME_RE.lastIndex = 0; return; }
    if (root.nodeType !== 1 || root.closest(KEEP)) return;
    if (!/Claude|GPT/.test(root.textContent) && !root.querySelector('[title*="Claude"],[title*="GPT"],[aria-label*="Claude"],[aria-label*="GPT"],[placeholder*="Claude"],[placeholder*="GPT"]')
      && !/Claude|GPT/.test((root.getAttribute('title') || '') + (root.getAttribute('aria-label') || '') + (root.getAttribute('placeholder') || ''))) return;
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: (n) => n.parentElement && !n.parentElement.closest(KEEP) && /Claude|GPT/.test(n.data) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
    for (let n; (n = w.nextNode());) { const v = fix(n.data); if (v !== n.data) n.data = v; }
    for (const el of [root, ...root.querySelectorAll('[title],[aria-label],[placeholder]')]) {
      if (el.closest(KEEP) && el.tagName !== 'TEXTAREA' && el.tagName !== 'INPUT') continue; if (el.closest('.wdlg')) continue;
      for (const a of ['title', 'aria-label', 'placeholder']) { const v = el.getAttribute(a); if (v && /Claude|GPT/.test(v)) { const nv = fix(v); if (nv !== v) el.setAttribute(a, nv); } }
    }
  }
  let nameObs = null;
  W.applyAiName = () => {
    if (!document.body) return;
    relabel(document.body);
    if (!nameObs) { nameObs = new MutationObserver((ms) => { if (aiName() === 'Claude' && !nameObs.gpt) return; for (const m of ms) { if (m.type === 'characterData') relabel(m.target); else for (const n of m.addedNodes) relabel(n); } });
      nameObs.observe(document.body, { childList: true, subtree: true, characterData: true }); }
    nameObs.gpt = aiName() !== 'Claude' || nameObs.gpt; // once renamed, keep watching so switching back renames back
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => { if (aiName() !== 'Claude') W.applyAiName(); }); else if (aiName() !== 'Claude') W.applyAiName();

  // ---------------------------------------------------------------- whole-notebook backup file
  W.backup = async () => {
    if (window.__nbBackupFile) return window.__nbBackupFile();
    await init(); const out = { app: 'lecture-notebook', v: 1, saved: new Date().toISOString(), docs: {}, blobs: {} };
    for (const [k, v] of mem) out.docs[k] = v;
    for (const [k, b] of blobs) out.blobs[k] = { type: b.type, data: await b64(b) };
    saveFile('lecture-notebook-backup-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(out), 'application/json');
  };
  // Put a whole-notebook backup (from this website or the claude.ai notebook) into this browser. A note in it replaces the one here: blocks the backup
  // doesn't have go, and the note as it was is kept as a version. Chats, the Recall sheet, readings and PDF comments are joined, so nothing newer is lost.
  // One transaction: all of it is stored, or (no space) nothing changes. → how many notes were replaced
  const NOTE = /^docs\/[^/]+$/, same = (a, b) => JSON.stringify(a) === JSON.stringify(b), kidsOf = (c) => [...(kids.get(c) || [])];
  const stamp = (v) => String((v && (v.updated || v.at || (Array.isArray(v.log) && v.log.length && v.log[v.log.length - 1].at))) || '');
  const union = (a, b) => { const has = new Set((a || []).map(x => x && x.id)); return (a || []).concat((b || []).filter(x => x && !has.has(x.id))); };
  function joinBackup(k, v, docs) { // a record that is in the backup and here
    const cur = mem.get(k); if (cur === undefined) return v; if (same(cur, v)) return cur;
    if (NOTE.test(k)) { if (v.trashed && !cur.trashed) { v = Object.assign({}, v); delete v.trashed; } return v; }
    if (/^courses\/[^/]+$/.test(k)) { const at = r => String(r.annAt || ''), C = new Map((cur.readings || []).map(r => [r.id, r])); // (each reading with the later copy of its marks)
      return Object.assign({}, v, { readings: union(v.readings, cur.readings).map(r => { const c = C.get(r.id); return c && at(c) > at(r) ? c : r; }) }); }
    if (/\/study\/recall$/.test(k) && window.RecallView) { const c = Object.assign({}, cur); delete c.gone; return window.RecallView.merge(c, v); } // (a card deleted since comes back)
    if (/^docs\/[^/]+\/(blocks|inkx)\//.test(k)) return v; // (the note is the backup's; as it was, it goes to Versions)
    const head = k.replace(/(\/chat\/scratch)-\d+$/, '$1'), hi = stamp(mem.get(head)) > stamp(docs[head]) ? cur : v; // scratch paper: all its parts from one side
    if (!/^courses\//.test(k)) return hi;
    const lo = hi === v ? cur : v, out = Object.assign({}, lo, hi); for (const f of ['box', 'hl', 'tx']) if (hi[f] || lo[f]) out[f] = union(hi[f], lo[f]); return out;
  }
  function planRestore(j) {
    const docs = new Map(), files = new Map(), del = [], here = [];
    for (const [k, v] of Object.entries(j.docs)) if (!/^settings\//.test(k)) { const x = joinBackup(k, v, j.docs); if (x !== mem.get(k)) docs.set(k, x); }
    for (const k of Object.keys(j.docs)) {
      if (!NOTE.test(k) || !mem.has(k)) continue; const now = kidsOf(k + '/blocks'), bs = now.map(p => mem.get(p)), was = mem.get(k).title || '', named = docs.has(k) && (docs.get(k).title || '') !== was;
      if (!now.length || !Object.keys(j.docs).some(p => p.startsWith(k + '/blocks/'))) continue; // (a backup without this note's blocks never empties it)
      const gone = now.concat(kidsOf(k + '/inkx')).filter(p => !(p in j.docs)); // extra blocks, and the extra parts of long drawings
      if (!gone.length && !named && ![...docs].some(([p, v]) => (p.startsWith(k + '/blocks/') || p.startsWith(k + '/inkx/')) && !same(v, mem.get(p)))) continue;
      const t = new Date(), id = 'v' + t.getTime().toString(36) + hexId().slice(0, 5);
      const blocks = bs.map(b => { const nx = (b.ink && b.ink.nx) || 0; if (!nx) return b; const { nx: _, ...ink } = b.ink; ink.strokes = [].concat(ink.strokes || []); // a long drawing is kept whole
        for (let i = 1; i <= nx; i++) { const c = mem.get(k + '/inkx/' + b.id + '-' + i); if (c) ink.strokes = ink.strokes.concat(c.strokes || []); } return Object.assign({}, b, { ink }); });
      docs.set(k + '/versions/' + id, { id, created: t.toISOString(), label: 'Before restoring a backup' + (named && was ? ': ' + was : ''), blocks }); del.push(...gone); here.push(k);
    }
    for (const [k, x] of Object.entries(j.blobs || {})) { const b = x instanceof Blob ? x : new Blob([fromB64(x.data)], { type: x.type }), old = blobs.get(k); if (!old || old.size !== b.size) files.set(k, b); }
    return { docs, files, del, here };
  }
  W.restoreData = async (j) => {
    await init(); const { docs, files, del, here } = planRestore(j);
    if (idb) await new Promise((res, rej) => {
      const tx = idb.transaction(['docs', 'blobs'], 'readwrite'), D = tx.objectStore('docs'), B = tx.objectStore('blobs'); let er = null;
      tx.oncomplete = () => res(); tx.onabort = () => rej(er || tx.error || new Error('write failed'));
      try { for (const [k, v] of docs) D.put(v, k); for (const k of del) D.delete(k); for (const [k, b] of files) B.put(b, k); } catch (e) { er = e; tx.abort(); }
    });
    for (const k of del) { mem.delete(k); index(k, false); } for (const [k, v] of docs) { mem.set(k, freeze(v)); index(k, true); } for (const [k, b] of files) blobs.set(k, b);
    return here.length;
  };
  // one or more backup files: the old single .json, or the .zip parts (notebook.json in part 1, files/<id> in every part)
  async function readBackups(list, onFile) {
    const out = { docs: null, blobs: {}, from: '' }; let n = 0;
    for (const file of list) {
      if (/\.json$/i.test(file.name) || file.type === 'application/json') {
        let j; try { j = JSON.parse(await file.text()); } catch (e) { throw new Error(file.name + ' isn’t a notebook backup.'); }
        if (!j || j.app !== 'lecture-notebook' || !j.docs) throw new Error(file.name + ' isn’t a notebook backup.');
        out.docs = Object.assign(out.docs || {}, j.docs); out.from = j.from || out.from;
        for (const [k, x] of Object.entries(j.blobs || {})) out.blobs[k] = x;
        continue;
      }
      if (!window.JSZip) throw new Error('Couldn’t open ' + file.name + '.');
      let z; try { z = await JSZip.loadAsync(file); } catch (e) { throw new Error(file.name + ' isn’t a notebook backup.'); }
      const mf = z.file('backup.json'); if (!mf) throw new Error(file.name + ' isn’t a notebook backup.');
      const meta = JSON.parse(await mf.async('string')); if (meta.app !== 'lecture-notebook') throw new Error(file.name + ' isn’t a notebook backup.');
      const nb = z.file('notebook.json'); if (nb) { const j = JSON.parse(await nb.async('string')); out.docs = Object.assign(out.docs || {}, j.docs || {}); out.from = j.from || out.from; }
      for (const [id, type] of Object.entries(meta.files || {})) { const f = z.file('files/' + id); if (!f) continue; const ab = await f.async('arraybuffer'); out.blobs[id] = new Blob([ab], { type: type || 'application/octet-stream' }); if (onFile) onFile(++n); }
    }
    return out;
  }
  // a question (go: the button's word) or, without go, a message → true when the button is pressed
  const ask = (html, go) => new Promise(res => { const d = dialog('<div style="font-size:14px">' + html + '</div><div class="row">' + (go ? '<button data-a="no">Cancel</button>' : '') + '<button class="go" data-a="yes">' + (go || 'OK') + '</button></div>'); let yes = false;
    d.addEventListener('closed', () => res(yes)); d.addEventListener('click', e => { const a = e.target.closest('[data-a]'); if (a) { yes = a.dataset.a === 'yes'; d.close(); } }); d.querySelector('.go').focus(); });
  W.restore = () => {
    const f = document.createElement('input'); f.type = 'file'; f.multiple = true; f.accept = '.zip,.json,application/zip,application/json';
    f.onchange = async () => {
      const list = [...(f.files || [])]; if (!list.length) return;
      const busy = dialog('<h3>Restoring…</h3><p class="msg" data-k="rm">Opening ' + (list.length > 1 ? list.length + ' files' : escH(list[0].name)) + '…</p>');
      let j; try { j = await readBackups(list, (n) => { const e = busy.querySelector('[data-k="rm"]'); if (e) e.textContent = 'Read ' + n + ' pictures and PDFs…'; }); } catch (e) { busy.close(); ask(escH(e.message || 'That file isn’t a notebook backup.')); return; }
      busy.close();
      const files = Object.keys(j.blobs).length;
      if (!j.docs) { if (!await ask('The notes are in part 1, which you didn’t pick. Add just the ' + files + ' pictures and PDFs?', 'Add')) return; j.docs = {}; }
      // course readings whose PDF isn't in the backup (nor already here) stay listed, marked "PDF not here", to upload again
      const have = (id) => !!(id && (j.blobs[id] || blobs.has(id)));
      for (const [k, v] of Object.entries(j.docs)) if (/^courses\/[^/]+$/.test(k) && v && Array.isArray(v.readings))
        j.docs[k] = Object.assign({}, v, { readings: v.readings.map(r => { if (!r || r.kind === 'link' || !r.asset) return r; const ok = have(r.asset) || have(r.ann); const x = Object.assign({}, r); if (ok) delete x.missing; else x.missing = true; if (ok && !have(r.ann)) delete x.ann; return x; }) });
      await init(); if (window.__nbFlush && !await window.__nbFlush()) { ask('Your last changes aren’t saved yet. Nothing was restored.'); return; }
      if (bc) { tell({ flush: 1 }); await new Promise(r => setTimeout(r, 400)); } // (what another tab has just typed is kept in Versions too)
      const n = planRestore(j).here.length;
      if (n && !await ask('Replace ' + n + (n > 1 ? ' notes' : ' note') + ' with this backup? The old ' + (n > 1 ? 'ones stay' : 'one stays') + ' in Versions.', 'Replace')) return;
      let free; hold = new Promise(ok => { free = ok; }); const wait = dialog('<h3>Restoring…</h3>'); // (saves wait, so an old one can't land on top)
      try { await W.restoreData(j); } catch (e) { hold = null; free(); wait.close(); ask((e && e.name) === 'QuotaExceededError' ? 'Not enough space. Nothing was restored.' : 'Couldn’t save it. Nothing was restored.'); return; }
      tell({ reload: 1 }); try { sessionStorage.setItem('nb.restored', '1'); } catch (e) {} location.reload();
    };
    f.click();
  };
  try { if (sessionStorage.getItem('nb.restored')) { sessionStorage.removeItem('nb.restored'); const t = setInterval(() => { if (window.NB && NB.state && NB.state.loadedDoc) { clearInterval(t); NB.toast('Restored'); } }, 100); } } catch (e) {}
  // ---------------------------------------------------------------- first visit: one note that teaches by doing
  async function seed() {
    const t = new Date().toISOString(); const put2 = async (p, v) => { mem.set(p, freeze(v)); index(p, true); await put('docs', p, v); };
    const d1 = 'start-' + hexId().slice(0, 8), key = /Mac|iPhone|iPad/.test(navigator.platform || '') ? '⌘J' : 'Ctrl+J'; // its own id in each browser, so two browsers' copies never count as the same note (Drive backups)
    await put2('docs/' + d1, { id: d1, title: 'Start here', course: '', created: t, updated: t, starter: true });
    const B = [
      ['p', 'Three things to try:'],
      ['h2', 'Write, during the lecture'],
      ['p', '☐ Click this line and type something.\n☐ Put a formula between dollar signs: $\\bar X_n \\to \\mu$.\n☐ On an empty line, press / and pick Definition. Typing def: does the same.'],
      ['box:thm', 'Let $X_1, X_2, \\dots$ be iid with mean $\\mu$ and finite variance. Then for every $\\varepsilon > 0$, $P(|\\bar X_n - \\mu| > \\varepsilon) \\to 0$.', 'Weak law of large numbers'],
      ['h2', 'Ask, when something is unclear'],
      ['p', '☐ Select “finite variance” and press Ask' + (matchMedia('(hover:none)').matches ? '' : ' (' + key + ')') + '.\n☐ Ask needs an AI account: ⋯, Settings.'],
      ['h2', 'Recall, after the lecture'],
      ['p', '☐ Recall, at the top: this note as short cards.'],
    ];
    let pos = 1024; for (const [type, text, title] of B) { const id = 'b' + d1.slice(6) + pos; const b = { id, type: type.startsWith('box:') ? 'box' : type, text, pos, created: t, mv: 2 }; if (type.startsWith('box:')) { b.kind = type.slice(4); b.title = title; } await put2('docs/' + d1 + '/blocks/' + id, b); pos += 1024; }
    try { localStorage.setItem('nb.last', d1); } catch (e) {}
  }
  // ---------------------------------------------------------------- what the notebook asks for
  window.claude = { web: true, use: async (name) => {
    if (name === 'db') { try { await init(); return db; } catch (e) { console.warn('Browser storage unavailable; notes will not be saved', e); return null; } }
    if (name === 'assets') { try { await init(); return assets; } catch (e) { return null; } }
    if (name === 'downloads') return downloads;
    if (name === 'sample') return sample;
    if (name === 'mcp') return mcp;
    return null;
  } };
})();
