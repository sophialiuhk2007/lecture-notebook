/* Lecture Notebook — web edition.
   On claude.ai the notebook runs inside an artifact that provides a database, file storage, downloads, Claude and Google Drive.
   On an ordinary website this script stands in for them:
     • notes are kept on this device in the browser's database (IndexedDB) and stay in sync between open tabs;
     • pictures and PDFs are stored there too;
     • AI features use the visitor's own API key for Claude (Anthropic) or OpenAI (kept only in this browser, sent only to that provider);
     • Google Drive backup uses the visitor's own Google sign-in (access only to the files this app creates);
     • ⚙ Settings connects both; "Back up notebook" / "Restore from backup" move everything as one file. */
(function () {
  'use strict';
  if (window.claude) return; // running on claude.ai: use the real thing
  const DBN = 'lecture-notebook';
  const W = window.__web = { version: 2 };
  const CFG = window.NB_CONFIG || {};
  const ls = { get: (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set: (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} } };
  const escH = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let idb = null; const mem = new Map(), kids = new Map(), blobs = new Map(), urls = new Map();
  const freeze = (v) => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); for (const k in v) freeze(v[k]); } return v; };
  const parent = (p) => p.slice(0, p.lastIndexOf('/'));
  const index = (p, on) => { const c = parent(p); let s = kids.get(c); if (!s) kids.set(c, s = new Set()); if (on) s.add(p); else s.delete(p); };

  // ---------------------------------------------------------------- IndexedDB
  const openIdb = () => new Promise((res, rej) => { const r = indexedDB.open(DBN, 1); r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs'); if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs'); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); r.onblocked = () => rej(new Error('blocked')); });
  const loadAll = () => new Promise(res => {
    const tx = idb.transaction(['docs', 'blobs'], 'readonly');
    const a = tx.objectStore('docs').openCursor(); a.onsuccess = () => { const c = a.result; if (c) { mem.set(c.key, freeze(c.value)); index(c.key, true); c.continue(); } };
    const b = tx.objectStore('blobs').openCursor(); b.onsuccess = () => { const c = b.result; if (c) { blobs.set(c.key, c.value); c.continue(); } };
    tx.oncomplete = () => res(); tx.onerror = () => res(); tx.onabort = () => res();
  });
  const put = (store, k, v) => new Promise((res, rej) => {
    if (!idb) return res();
    const tx = idb.transaction(store, 'readwrite'); const os = tx.objectStore(store); if (v === undefined) os.delete(k); else os.put(v, k);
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
  if (bc) bc.onmessage = (e) => { const m = e.data || {}; if (m.p) apply(m.p, m.v); if (m.blob) { blobs.set(m.blob, m.data); } if (m.reload) location.reload(); };
  const db = {
    doc: (p) => ({
      async get() { await init(); return docSnap(p); },
      // (after the write finishes, listeners hear about it again: the notebook skips blocks while their save is in flight)
      async set(body) { await init(); const v = JSON.parse(JSON.stringify(body)); apply(p, v); await put('docs', p, v); if (bc) bc.postMessage({ p, v }); setTimeout(() => notify(parent(p)), 0); },
      async delete() { await init(); apply(p, undefined); await put('docs', p, undefined); if (bc) bc.postMessage({ p, v: undefined }); setTimeout(() => notify(parent(p)), 0); },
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
  };

  // ---------------------------------------------------------------- downloads
  const saveFile = (filename, data, type) => { const b = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' }); const u = URL.createObjectURL(b); const a = document.createElement('a'); a.href = u; a.download = filename || 'download'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); };
  const downloads = { async save(r) { saveFile(r.filename, r.data, r.type); return { status: 'saved' }; } };
  const b64 = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob); });
  const fromB64 = (s) => { const bin = atob(s); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };

  // ---------------------------------------------------------------- AI: Claude (Anthropic) or OpenAI, with the visitor's own API key
  // Each provider keeps its own key and model in this browser; the key is sent only to that provider's API.
  const PROV = 'nb.web.provider';
  const P = {
    anthropic: { name: 'Claude', co: 'Anthropic', key: 'nb.web.anthropicKey', model: 'nb.web.model', def: 'claude-opus-5-5', ph: 'sk-ant-…',
      keyUrl: 'https://console.anthropic.com/settings/keys', keySite: 'console.anthropic.com → API keys', sub: 'A claude.ai Pro/Max subscription' },
    openai: { name: 'OpenAI', co: 'OpenAI', key: 'nb.web.openaiKey', model: 'nb.web.oaModel', def: '', ph: 'sk-…',
      keyUrl: 'https://platform.openai.com/api-keys', keySite: 'platform.openai.com → API keys', sub: 'A ChatGPT Plus/Pro subscription',
      oa: true, base: 'https://api.openai.com/v1/', auth: (k) => ({ Authorization: 'Bearer ' + k }) },
    // Harvard's HUIT API Portal: OpenAI behind Harvard's gateway (the free Community Developer tier included). The portal shows
    // a Key and a Secret for your app; requests carry the Key in an "api-key" header (the Secret isn't used).
    harvard: { name: 'Harvard OpenAI', co: 'Harvard’s HUIT API gateway', key: 'nb.web.huitKey', model: 'nb.web.huitModel', def: '', ph: 'The Key from the HUIT API Portal (not the Secret)',
      keyUrl: 'https://portal.apis.huit.harvard.edu/', keySite: 'portal.apis.huit.harvard.edu → your app → API Keys', sub: '',
      oa: true, get base() { return huitBase(); }, auth: (k) => ({ 'api-key': k }),
      fallbackModels: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
      prefer: ['gpt-5-mini', 'gpt-4.1-mini', 'gpt-4o-mini'] }, // inexpensive defaults: the community product has $10 a month
  };
  // Harvard's address (v1 was retired on 10/1/26); ⚙ Settings → AI → Harvard → Gateway address can point it elsewhere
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
  const GW_MSG = 'Harvard’s gateway doesn’t accept calls from web pages, so this page can’t reach it directly. Set up the small relay described in the README (“Harvard relay”) and paste its address under ⚙ Settings → AI → Harvard OpenAI → Gateway address.';
  const gwDenied = (t) => /Invalid ApiKey|FailedToResolveAPIKey|InvalidApiKeyForGivenResource|not approved/i.test(t || '');
  // models that answer chat (not speech, images, embeddings, search…); dated snapshots left out to keep the list short
  const OA_CHAT = (id) => /^(gpt-|o\d|chatgpt-)/.test(id) && !/(audio|realtime|tts|transcribe|search|image|embedding|instruct|codex|moderation|computer-use|-\d{4}-\d{2}-\d{2}$)/.test(id);
  async function listModels(pv, key) {
    if (P[pv].oa) {
      let r; try { r = await fetch(P[pv].base + 'models', { headers: oaHdrs(pv, key) }); } catch (e) { if (!P[pv].fallbackModels) throw { code: 'network' }; r = { ok: false, status: 0, text: async () => '' }; } // (Harvard: an unreadable refusal — check with a chat request below)
      if (r.ok) { const j = await r.json().catch(() => ({})); const ms = (j.data || []).filter(m => OA_CHAT(m.id)).sort((a, b) => (b.created || 0) - (a.created || 0)).map(m => ({ id: m.id, name: m.id })); if (ms.length || !P[pv].fallbackModels) return ms; }
      const t = r.ok ? '' : await r.text().catch(() => '');
      if (!P[pv].fallbackModels) throw { code: r.status === 401 || r.status === 403 ? 'bad_key' : 'upstream_error', message: t };
      // a gateway that doesn't list models: check the key with a one-word answer instead, then offer the usual models
      const m0 = P[pv].fallbackModels[0];
      let c; try { c = await fetch(P[pv].base + 'chat/completions', { method: 'POST', headers: oaHdrs(pv, key), body: JSON.stringify({ model: m0, messages: [{ role: 'user', content: 'Reply with OK.' }], max_completion_tokens: 5 }) }); } catch (e) { throw { code: navigator.onLine === false ? 'network' : 'gw_opaque' }; }
      if (!c.ok) { const ct = await c.text().catch(() => ''); throw { code: c.status === 401 || c.status === 403 ? 'bad_key' : 'upstream_error', message: ct, gw: gwDenied(ct) }; }
      return P[pv].fallbackModels.map(id => ({ id, name: id }));
    }
    let r; try { r = await fetch(API + 'models?limit=100', { headers: hdrs(key) }); } catch (e) { throw { code: 'network' }; }
    if (!r.ok) throw { code: r.status === 401 || r.status === 403 ? 'bad_key' : 'upstream_error', message: await r.text().catch(() => '') };
    const j = await r.json(); return (j.data || []).map(m => ({ id: m.id, name: m.display_name || m.id }));
  }
  const pickDefault = (pv, ms) => P[pv].oa
    ? ((P[pv].prefer || []).find(id => ms.some(m => m.id === id))) || ((ms.find(m => /^gpt-\d/.test(m.id) && !/mini|nano/.test(m.id)) || ms.find(m => /^gpt-\d/.test(m.id)) || ms[0] || {}).id || '')
    : ((ms.find(m => m.id === P.anthropic.def) || ms.find(m => /opus/i.test(m.id)) || ms.find(m => /sonnet/i.test(m.id)) || ms[0] || {}).id || P.anthropic.def);
  const TIER_EFFORT = { quick: 'low', default: 'medium', complex: 'high' };
  // ⚙ Settings → AI → Effort: 'auto' = by task (quick look-ups low, answers medium, big jobs high); otherwise this for every answer
  // (the handwriting / PDF conversion dialogs have their own model + effort pickers, which win when they're used)
  const EFF = 'nb.web.effort';
  const effortChoices = (pv) => [['auto', 'Automatic (by task)'], ['low', 'Low — fastest, cheapest'], ['medium', 'Medium'], ['high', 'High — most careful']].concat(P[pv].oa ? [] : [['xhigh', 'Extra high'], ['max', 'Max — slowest, costliest']]);
  const IMG_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
  const noKey = () => ({ code: 'not_granted', webMsg: 'Connect an AI first: ⚙ Settings → AI (Claude or OpenAI, with your own API key).' });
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
        if (e.status === 401 || e.status === 403) { ls.set(P.anthropic.key, ''); throw { code: 'not_granted', webMsg: 'Your Anthropic API key was not accepted — reconnect in ⚙ Settings → AI.' }; }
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
    const PV = P[pv], keyBad = { code: 'not_granted', webMsg: pv === 'harvard' ? 'Harvard’s gateway didn’t accept that key — paste the Key (not the Secret) in ⚙ Settings → AI, and check the portal shows your app’s OpenAI access as approved.' : 'Your OpenAI API key was not accepted — reconnect in ⚙ Settings → AI.' };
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
        if (e.status === 404 && /model/i.test(t)) { ls.set(PV.model, ''); throw { code: 'upstream_error', webMsg: 'That model isn’t available to your key — pick another in ⚙ Settings → AI.' }; }
        if (e.status === 400) continue; // an option this model doesn't take: try the next plan
        throw { code: 'upstream_error', message: t };
      }
    }
    throw { code: 'upstream_error', message: last && last.body };
  }
  async function sample(input, o) {
    input = window.AnnCore.explicitTex(input); // formulas typed in short forms go to Claude as LaTeX
    o = o || {};
    const pv = provider(), key = getKey(pv); if (!key) throw noKey();
    const LV = ['low', 'medium', 'high', 'xhigh', 'max'], pref = ls.get(EFF);
    const effort = LV.includes(o.effort) ? o.effort : LV.includes(pref) ? pref : (TIER_EFFORT[o.modelTier] || 'medium');
    return P[pv].oa ? sampleOA(pv, key, input, o, effort) : sampleClaude(key, input, o, effort);
  }
  // the notebook's own "Model" pickers (e.g. handwriting → typed notes) list Claude models; with OpenAI they use your OpenAI model
  W.aiModels = () => { const pv = provider(); return P[pv].oa ? [['', 'Your ' + P[pv].name + ' model (' + (chosenModel(pv) || 'set in ⚙ Settings') + ')']] : null; };
  sample.limits = async () => ({ maxInputBytes: 30000000, images: { maxPerCall: 20, maxBytes: 5 * 1024 * 1024, mediaTypes: IMG_TYPES }, modelTiers: ['quick', 'default', 'complex'] });
  sample.json = async (input, o) => { const r = await sample(input, o); const t = r.text.replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, ''); try { return JSON.parse(t); } catch (e) { throw { code: 'invalid_json', text: r.text }; } };

  // ---------------------------------------------------------------- Google Drive, with the visitor's own Google sign-in
  // Scope drive.file: the app sees only files it created (its backup folder), nothing else in the visitor's Drive.
  const GID = 'nb.web.gClientId', GTOK = 'nb.web.gTok', GON = 'nb.web.gOn';
  const SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const clientId = () => ls.get(GID) || CFG.googleClientId || '';
  let tok = null; try { tok = JSON.parse(ls.get(GTOK) || 'null'); } catch (e) {}
  const tokOk = () => tok && tok.t && Date.now() < tok.exp - 60000;
  let gis = null;
  const loadGis = () => gis || (gis = new Promise((res, rej) => { if (window.google && google.accounts && google.accounts.oauth2) return res(); const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = () => res(); sc.onerror = () => { gis = null; rej({ code: 'server_unavailable', webMsg: 'Couldn’t load Google sign-in — check your connection or ad blocker.' }); }; document.head.appendChild(sc); }));
  if (clientId() && ls.get(GON)) loadGis().catch(() => {}); // ready before the first click, so the sign-in pop-up isn't blocked
  const needSignIn = { code: 'approval_required', webMsg: 'Google Drive needs you to sign in again — click “Back up now” in the Drive menu.' };
  function signIn(interactive) {
    if (tokOk()) return Promise.resolve(tok.t);
    if (!clientId()) return Promise.reject({ code: 'server_not_connected', webMsg: 'Google Drive isn’t set up on this site — see ⚙ Settings.' });
    const active = interactive || (navigator.userActivation ? navigator.userActivation.isActive : false);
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
    try { if (tok && tok.t && window.google && google.accounts && google.accounts.oauth2) google.accounts.oauth2.revoke(tok.t, () => {}); } catch (e) {}
    tok = null; ls.set(GTOK, ''); ls.set(GON, '');
    const D = window.__nbDrive; if (D && D.cfg) { D.cfg.auto = false; D.cfg.folderId = null; D.cfg.imgFolderId = null; D.cfg.folderUrl = null; D.cfg.files = {}; D.cfg.images = {}; D.saveCfg(); D.status = 'off'; D.render(); }
  };

  // ---------------------------------------------------------------- dialogs (their own styles, so they work before the notebook loads)
  const css = document.createElement('style');
  css.textContent = '.wdlg{position:fixed;inset:0;z-index:2000;background:rgba(20,24,30,.38);display:flex;align-items:flex-start;justify-content:center;padding:max(12px,5vh) 12px 12px;overflow:auto}' +
    '.wdlg>div{background:var(--panel,#fff);color:var(--ink,#1b2430);border:1px solid var(--line,#d9dee4);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.25);width:min(460px,100%);box-sizing:border-box;padding:12px 14px;font:13px/1.45 var(--f-ui,system-ui,sans-serif)}' +
    '.wdlg h3{margin:0;font-size:15px}.wdlg h4{margin:0;font-size:14px;display:flex;align-items:center;gap:8px}.wdlg p{margin:4px 0}' +
    '.wdlg .sec{border:1px solid var(--line,#d9dee4);border-radius:9px;margin-top:8px;padding:0}.wdlg .sec>summary{list-style:none;display:flex;align-items:center;gap:8px;padding:8px 11px;cursor:pointer;color:inherit;font-size:13.5px;user-select:none;border-radius:9px}' +
    '.wdlg .sec>summary::-webkit-details-marker{display:none}.wdlg .sec>summary:hover{background:var(--panel-2,#f4f6f8)}.wdlg .sec>summary .chev{margin-left:auto;color:var(--muted,#667);font-size:11px;transition:transform .15s}.wdlg .sec[open]>summary .chev{transform:rotate(90deg)}' +
    '.wdlg .sec .sb{padding:2px 11px 10px}' +
    '.wdlg .st{font:500 11px var(--f-ui,system-ui);padding:1px 7px;border-radius:99px;background:var(--panel-2,#f4f6f8);color:var(--muted,#5c6773);white-space:nowrap}.wdlg .st.on{color:var(--k-ex,#2e7d32);background:color-mix(in srgb,var(--k-ex,#2e7d32) 12%,transparent)}' +
    '.wdlg input,.wdlg select{width:100%;box-sizing:border-box;padding:6px 8px;border:1px solid var(--line,#c9ced6);border-radius:7px;background:var(--panel-2,#f4f6f8);color:inherit;font:12.5px var(--f-mono,ui-monospace,monospace);margin:4px 0}' +
    '.wdlg select{font-family:var(--f-ui,system-ui)}.wdlg label.ck{display:flex;gap:7px;align-items:center;margin:6px 0 0;font-size:12.5px}.wdlg label.ck input{width:auto;margin:0}' +
    '.wdlg .g2{display:grid;grid-template-columns:1fr 1fr;gap:0 8px}.wdlg .g2 label{font-size:11.5px;color:var(--muted,#667);min-width:0}@media (max-width:420px){.wdlg .g2{grid-template-columns:1fr}}' +
    '.wdlg .row{display:flex;gap:6px;justify-content:flex-end;align-items:center;margin-top:6px;flex-wrap:wrap}.wdlg .row.l{justify-content:flex-start}.wdlg .row .msg{flex:1 1 140px;margin:0}' +
    '.wdlg button{padding:5px 10px;border-radius:7px;border:1px solid var(--line,#c9ced6);background:var(--panel,#fff);color:inherit;cursor:pointer;font:12.5px var(--f-ui,system-ui)}.wdlg button:hover{background:var(--panel-2,#f4f6f8)}' +
    '.wdlg button.go{background:var(--accent,#2f5d8a);color:var(--accent-ink,#fff);border-color:var(--accent,#2f5d8a)}.wdlg button:disabled{opacity:.55;cursor:default}.wdlg button.x{border:0;padding:4px 7px;font-size:14px}' +
    '.wdlg .msg{font-size:12px;color:var(--muted,#667)}.wdlg .msg:empty{display:none}.wdlg .msg.err{color:var(--k-warn,#b3261e)}.wdlg .msg.ok{color:var(--k-ex,#2e7d32)}' +
    '.wdlg .prov{display:flex;gap:4px;flex-wrap:wrap;margin:2px 0 4px}.wdlg .prov label{display:inline-flex;align-items:center;gap:5px;border:1px solid var(--line,#c9ced6);border-radius:99px;padding:3px 10px;font-size:12px;cursor:pointer;margin:0}.wdlg .prov input{position:absolute;opacity:0;width:1px;height:1px;margin:0;pointer-events:none}' +
    '.wdlg .prov label:has(input:checked){background:var(--accent,#2f5d8a);border-color:var(--accent,#2f5d8a);color:var(--accent-ink,#fff)}.wdlg .prov label:has(input:focus-visible){outline:2px solid var(--accent,#2f5d8a);outline-offset:2px}.wdlg .prov i{font-style:normal;font-size:10px;opacity:.8}' +
    '.wdlg ol.steps{margin:4px 0 2px;padding-left:18px;font-size:12px;color:var(--muted,#667)}.wdlg ol.steps li{margin:2px 0}.wdlg code{font:11.5px var(--f-mono,monospace)}.wdlg small,.wdlg .hint{color:var(--muted,#667);font-size:11.5px;display:block;line-height:1.4}.wdlg a{color:var(--accent,#2f5d8a)}.wdlg details.sub{margin-top:4px}.wdlg details.sub>summary{cursor:pointer;color:var(--muted,#667);font-size:11.5px}';
  document.head.appendChild(css);
  const dialog = (html) => { const d = document.createElement('div'); d.className = 'wdlg'; d.innerHTML = '<div role="dialog" aria-modal="true">' + html + '</div>'; document.body.appendChild(d);
    const close = () => { d.remove(); document.removeEventListener('keydown', esc, true); }; const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', esc, true); d.addEventListener('mousedown', e => { if (e.target === d) close(); }); d.close = close; return d; };

  // ⚙ Settings: AI (Claude or OpenAI) and Google Drive in one place
  W.settings = (focus) => {
    const pv = provider(), PV = P[pv], hasKey = !!getKey(pv), D = window.__nbDrive, gOn = !!ls.get(GON), cid = clientId();
    if (cid) loadGis().catch(() => {}); // loaded before the Connect click, so the sign-in pop-up opens straight from it
    // sections fold away; each opens on its own when it still needs setting up, and remembers how you left it
    let remembered = {}; try { remembered = JSON.parse(ls.get('nb.web.setOpen') || '{}'); } catch (e) {}
    const openSec = (k, need) => (focus === k || (k in remembered ? remembered[k] : need)) ? ' open' : '';
    const help = pv === 'harvard' ? 'Paste the <b>Key</b> (not the Secret) from the <a href="' + PV.keyUrl + '" target="_blank" rel="noopener">HUIT API Portal</a>. Uses your Harvard allowance' + (CFG.harvardRelay ? '; nothing else to set up.' : '.')
      : 'Key from <a href="' + PV.keyUrl + '" target="_blank" rel="noopener">' + PV.keySite.split(' → ')[0] + '</a>, billed to your ' + PV.co + ' account (' + PV.sub.replace(/^A /, 'a ') + ' can’t be used here).';
    const L = (u, t) => '<a href="' + u + '" target="_blank" rel="noopener">' + t + '</a>';
    const howTo = pv === 'anthropic' ? ['Open ' + L('https://console.anthropic.com/', 'console.anthropic.com') + ' and sign in (or sign up).', '<b>Billing</b>: add a little credit — you pay only for what you use.', '<b>API keys → Create key</b>, copy it (it starts with <code>sk-ant-</code>) and paste it above.']
      : pv === 'openai' ? ['Open ' + L('https://platform.openai.com/', 'platform.openai.com') + ' and sign in.', '<b>Settings → Billing</b>: add a little credit.', '<b>API keys → Create new secret key</b>, copy it (<code>sk-…</code>) and paste it above.']
      : ['Open the ' + L('https://portal.apis.huit.harvard.edu/', 'HUIT API Portal') + ' and sign in with HarvardKey.', 'Register an app with <b>OpenAI for Community Developers</b> (free, $10 a month; FAS &amp; HUIT).', 'Open the app’s API keys and copy the <b>Key</b> (not the Secret); paste it above.'];
    const d = dialog(
      '<div style="display:flex;align-items:center;gap:8px"><h3>⚙ Settings</h3><span class="hint" style="display:inline">stored only in this browser</span><span style="flex:1"></span><a class="hint" style="display:inline;font-size:12px" href="guide.html" target="_blank" rel="noopener">Guide ↗</a><button class="x" data-x="close" aria-label="Close">✕</button></div>' +
      '<details class="sec" data-sec="ai"' + openSec('ai', !hasKey) + '><summary><b>✦ AI</b><span class="st' + (hasKey ? ' on' : '') + '" data-cst>' + (hasKey ? PV.name + (chosenModel(pv) ? ' · ' + escH(chosenModel(pv)) : '') : 'Not connected') + '</span><span class="chev">▶</span></summary><div class="sb">' +
      '<div class="prov" role="radiogroup" aria-label="AI provider">' + ['anthropic', 'openai', 'harvard'].map(k => '<label><input type="radio" name="nbprov" value="' + k + '"' + (k === pv ? ' checked' : '') + '>' + (k === 'anthropic' ? 'Claude' : k === 'openai' ? 'OpenAI' : 'Harvard OpenAI') + (getKey(k) ? ' <i>✓</i>' : '') + '</label>').join('') + '</div>' +
      '<small>' + help + ' The key is sent only to ' + PV.co + '.</small>' +
      '<input data-k="key" type="password" placeholder="' + PV.ph + '" autocomplete="off" spellcheck="false" value="' + (hasKey ? '••••••••••••' : '') + '" aria-label="' + PV.co + ' API key">' +
      (hasKey ? '' : '<details class="sub"><summary>How do I get a key?</summary><ol class="steps">' + howTo.map(x => '<li>' + x + '</li>').join('') + '</ol></details>') +
      '<div class="g2"><label>Model<select data-k="model" aria-label="Model">' + (chosenModel(pv) ? '<option value="' + escH(chosenModel(pv)) + '">' + escH(chosenModel(pv)) + '</option>' : '<option value="">(connect first)</option>') + '</select></label>' +
      '<label title="How hard the model thinks before answering: higher is slower and uses more of your credit">Effort<select data-k="effort" aria-label="Effort">' + (() => { const cur = ls.get(EFF) || 'auto', ch = effortChoices(pv), v = ch.some(c => c[0] === cur) ? cur : 'high'; return ch.map(([k, l]) => '<option value="' + k + '"' + (k === v ? ' selected' : '') + '>' + l + '</option>').join(''); })() + '</select></label></div>' +
      (pv === 'harvard' ? '<details class="sub"' + (ls.get('nb.web.huitBase') ? ' open' : '') + '><summary>Advanced: gateway address</summary><small>' + (CFG.harvardRelay ? 'This site already relays to Harvard’s Community Developers product. Change this only for another product (e.g. pay-as-you-go OpenAI Direct) or your own relay.' : 'Harvard doesn’t accept calls from web pages: paste your relay’s address (README → “Harvard relay”).') + '</small><input data-k="hbase" spellcheck="false" placeholder="' + HUIT_DEFAULT + '" value="' + escH(ls.get('nb.web.huitBase')) + '"></details>' : '') +
      '<div class="row"><div class="msg" data-k="cmsg"></div>' + (hasKey ? '<button data-x="rmkey">Disconnect</button>' : '') + '<button class="go" data-x="savekey">' + (hasKey ? 'Save' : 'Connect') + '</button></div>' +
      (hasKey ? '' : '<small style="margin-top:4px">Optional: everything except the ✦ tools works without an AI.</small>') + '</div></details>' +
      '<details class="sec" data-sec="drive"' + openSec('drive', !gOn) + '><summary><b>☁ Google Drive</b><span class="st' + (gOn ? ' on' : '') + '" data-gst>' + (gOn ? (D && D.cfg && D.cfg.auto ? 'Connected · auto backup' : 'Connected') : 'Not connected') + '</span><span class="chev">▶</span></summary><div class="sb">' +
      '<small>' + (gOn ? 'Backs up to “Lecture Notebook backups” in your Drive and keeps loaded notes in sync.' : 'Sign in with Google once: your notes back up to a “Lecture Notebook backups” folder in <b>your</b> Drive, and you can load them on any device.') + ' The app sees only the files it creates.</small>' +
      (cid ? '' : '<small class="msg err">Needs a Google OAuth client ID: paste one under Advanced (README → “Google Drive”).</small>') +
      (gOn ? '<label class="ck"><input type="checkbox" data-k="auto"' + (D && D.cfg && D.cfg.auto ? ' checked' : '') + '> Back up automatically and keep loaded notes in sync</label>' : '') +
      '<div class="row"><div class="msg" data-k="gmsg"></div>' + (gOn ? '<button data-x="gout">Disconnect</button><button data-x="gload">Load from Drive…</button><button class="go" data-x="gnow">Back up now</button>' : '<button class="go" data-x="gin"' + (cid ? '' : ' disabled') + '>Connect Google Drive</button>') + '</div>' +
      '<details class="sub"' + (cid ? '' : ' open') + '><summary>Advanced</summary><small>Google OAuth client ID (a “Web application” client whose JavaScript origin is this site).</small><input data-k="cid" placeholder="1234-abc.apps.googleusercontent.com" spellcheck="false" value="' + escH(ls.get(GID)) + '"' + (CFG.googleClientId ? ' title="Leave empty to use this site’s own: ' + escH(CFG.googleClientId) + '"' : '') + '><div class="row"><button data-x="savecid">Save client ID</button></div></details></div></details>' +
      '<details class="sec" data-sec="file"' + openSec('file', false) + '><summary><b>⤓ Backup file</b><span class="st">everything in this browser</span><span class="chev">▶</span></summary><div class="sb">' +
      '<small>A .zip with every note, drawing, picture and PDF (big notebooks: several parts), to keep or to move to another browser. To restore, pick all the parts at once.</small>' +
      '<div class="row l"><button data-x="backup">⤓ Back up to a file</button><button data-x="restore">⤒ Restore from a file</button></div></div></details>');
    d.querySelectorAll('details.sec').forEach(x => x.addEventListener('toggle', () => { remembered[x.dataset.sec] = x.open; ls.set('nb.web.setOpen', JSON.stringify(remembered)); }));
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
        if (pv === 'harvard' && /^sk-/.test(k)) { say(cmsg, 'That looks like an ' + (/^sk-ant-/.test(k) ? 'Anthropic' : 'OpenAI') + ' key — for Harvard, paste the Key from the HUIT API Portal, or choose ' + (/^sk-ant-/.test(k) ? 'Claude' : 'OpenAI') + ' above.', 'err'); return; }
        if (pv === 'openai' && /^sk-ant-/.test(k)) { say(cmsg, 'That looks like an Anthropic (Claude) key — choose Claude above, or paste an OpenAI key.', 'err'); return; }
        if (pv === 'anthropic' && /^sk-(proj-|svcacct-)/.test(k)) { say(cmsg, 'That looks like an OpenAI key — choose OpenAI above, or paste an Anthropic key.', 'err'); return; }
        x.disabled = true; say(cmsg, 'Checking the key…');
        try { const ms = await listModels(pv, k); ls.set(PV.key, k); const keep = ms.some(m => m.id === sel.value) ? sel.value : ''; fillModels(ms); if (keep) sel.value = keep; ls.set(PV.model, sel.value || pickDefault(pv, ms));
          d.querySelector('[data-cst]').textContent = PV.name + (sel.value ? ' · ' + sel.value : ''); d.querySelector('[data-cst]').classList.add('on'); inp.value = '••••••••••••'; say(cmsg, 'Connected — using ' + (sel.options[sel.selectedIndex] || {}).text + '.', 'ok'); }
        catch (er) { say(cmsg, er.code === 'gw_opaque' ? GW_MSG : er.code === 'bad_key' ? (pv === 'harvard' ? 'Harvard’s gateway didn’t accept that key. Check you copied the Key (not the Secret), and that the portal shows your app’s OpenAI access as approved (not “Partially active”).' : 'That key was not accepted — check it was copied in full.') : 'Couldn’t reach ' + PV.co + ' — check your connection.', 'err'); }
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
      if (e.target.name === 'nbprov') { ls.set(PROV, e.target.value); d.close(); W.applyAiName(); W.settings(); }
      if (e.target === $q('auto')) { const D2 = window.__nbDrive; if (D2) D2.setAuto(e.target.checked); }
    });
    setTimeout(() => { const f = focus === 'drive' ? d.querySelector('[data-x="gin"],[data-x="gnow"]') : (!hasKey ? inp : null); if (f) f.focus(); }, 30);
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
  // put a whole-notebook backup (from this website or the claude.ai notebook) into this browser
  W.restoreData = async (j) => {
    await init();
    for (const [k, v] of Object.entries(j.docs)) { if (/^settings\//.test(k)) continue; mem.set(k, freeze(v)); index(k, true); await put('docs', k, v); }
    for (const [k, x] of Object.entries(j.blobs || {})) { const b = x instanceof Blob ? x : new Blob([fromB64(x.data)], { type: x.type }); blobs.set(k, b); await put('blobs', k, b); }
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
  W.restore = () => {
    const f = document.createElement('input'); f.type = 'file'; f.multiple = true; f.accept = '.zip,.json,application/zip,application/json';
    f.onchange = async () => {
      const list = [...(f.files || [])]; if (!list.length) return;
      const busy = dialog('<h3>Restoring…</h3><p class="msg" data-k="rm">Opening ' + (list.length > 1 ? list.length + ' files' : escH(list[0].name)) + '…</p>');
      let j; try { j = await readBackups(list, (n) => { const e = busy.querySelector('[data-k="rm"]'); if (e) e.textContent = 'Read ' + n + ' pictures and PDFs…'; }); } catch (e) { busy.close(); alert(e.message || 'That file isn’t a notebook backup.'); return; }
      busy.close();
      const files = Object.keys(j.blobs).length;
      if (!j.docs) { if (!confirm('These files hold only pictures and PDFs (' + files + '). The notes are in part 1 of the backup — pick it together with the other parts. Add just the pictures and PDFs now?')) return; j.docs = {}; }
      // course readings whose PDF isn't in the backup (nor already here) stay listed, marked "PDF not here", to upload again
      const have = (id) => !!(id && (j.blobs[id] || blobs.has(id)));
      for (const [k, v] of Object.entries(j.docs)) if (/^courses\/[^/]+$/.test(k) && v && Array.isArray(v.readings))
        j.docs[k] = Object.assign({}, v, { readings: v.readings.map(r => { if (!r || r.kind === 'link' || !r.asset) return r; const ok = have(r.asset) || have(r.ann); const x = Object.assign({}, r); if (ok) delete x.missing; else x.missing = true; if (ok && !have(r.ann)) delete x.ann; return x; }) });
      const n = Object.keys(j.docs).filter(k => /^docs\/[^/]+$/.test(k)).length;
      if (n && !confirm('Add the ' + n + ' notes' + (files ? ' and ' + files + ' pictures/PDFs' : '') + ' from this backup' + (j.from === 'claude.ai' ? ' (made in the claude.ai notebook)' : '') + ' to this browser? A note that is already here is replaced by the backup’s copy; nothing else is deleted.')) return;
      await W.restoreData(j);
      if (bc) bc.postMessage({ reload: 1 }); location.reload();
    };
    f.click();
  };
  W.menu = () => [{ sep: 1 },
    { html: '✦ Take the tour<small>a 1-minute walk through the notebook</small>', fn: () => W.tour() },
    { html: '📘 User guide<small>every feature, opens in a new tab</small>', fn: () => window.open('guide.html', '_blank', 'noopener') },
    { html: '⚙ Settings<small>' + (getKey() ? P[provider()].name + ' connected' : 'connect Claude or OpenAI') + ' · ' + (ls.get(GON) ? 'Drive connected' : 'connect Google Drive') + '</small>', fn: () => W.settings() },
    { html: '⤓ Back up whole notebook<small>.zip with every note, drawing, picture and PDF</small>', fn: () => W.backup() },
    { html: '⤒ Restore from a backup file', fn: () => W.restore() },
    { html: 'About this web edition<small>notes stay in this browser on this device</small>', fn: () => W.about() }];
  W.about = () => { const d = dialog('<h3>Lecture Notebook — web edition</h3><p>Your notes are saved in this browser, on this device. Nothing is uploaded unless you connect Google Drive or use AI (Claude or OpenAI).</p><p>Clearing this site’s data deletes the notes here, so turn on Google Drive backup in ⚙ Settings, or use <b>Back up whole notebook</b> now and then.</p><p>AI features use your own API key from Claude (Anthropic) or OpenAI; Google Drive backup uses your own Google account. Both are set up in ⚙ Settings.</p><div class="row"><button class="go" data-x="ok">OK</button></div>'); d.addEventListener('click', e => { if (e.target.closest('[data-x]')) d.close(); }); };

  // ---------------------------------------------------------------- first visit: two demo notes
  async function seed() {
    const t = new Date().toISOString(); const put2 = async (p, v) => { mem.set(p, freeze(v)); index(p, true); await put('docs', p, v); };
    // each browser's demo notes get their own ids, so two browsers' copies never count as the same note (Drive backups)
    const sfx = hexId().slice(0, 8), d1 = 'demo-welcome-' + sfx, d2 = 'demo-ink-' + sfx;
    await put2('docs/' + d1, { id: d1, title: 'Welcome — try the notebook', course: 'Demo', created: t, updated: t });
    const B = [
      ['h2', 'Typing math the easy way'],
      ['p', 'Type $\uE0A1x_i$ or $\uE0A1X ~ N(mu, sigma^2)$ in a sentence and it becomes a formula; your other words stay words. A dollar sign starts a formula of your own, in LaTeX, short forms, or both: $\uE0A1\\int_0^1 f(x)\\,dx = lim_(n->oo) 1/n sum_(i=1)^n f(i/n)$. Click it to see how it is written.'],
      ['box:def', 'A random vector $X$ is *Multivariate Normal* if $t\'X$ is Normal for every constant vector $t$.', 'Multivariate Normal'],
      ['box:thm', 'The distribution of a random vector $X$ is determined by the distributions of all the linear combinations $t\'X$.', 'Cramér–Wold'],
      ['math', '\uE0A1Var(t\'X) = t\' Sigma t >= 0'],
      ['p', 'Select some text and press 💬 to comment, or ✦ Claude to ask about it. Any block can also become a comment: right-click it (or its ⋯) → 💬 Turn into a comment.'],
      ['p', 'Optional extras: AI help (your own Claude, OpenAI or Harvard key) and Google Drive backup, both under ⚙ Settings at the top right. For a walk-through: Export → ✦ Take the tour.'],
      ['h2', 'Handwriting'],
      ['p', 'Open “Handwriting demo” in the sidebar to write with a stylus or mouse, or press ✎ at the top for scratch paper next to your notes.'],
    ];
    let pos = 1024; for (const [type, text, title] of B) { const id = 'b' + d1.slice(5).replace(/-/g, '') + pos; const b = { id, type: type.startsWith('box:') ? 'box' : type, text, pos, created: t }; if (type.startsWith('box:')) { b.kind = type.slice(4); b.title = title; } if (pos === 1024 * 6) b.comments = [{ id: 'c1', quote: 'comment', text: 'Comments sit in the margin. Reply, resolve, or ask Claude from here.', who: 'me', created: t, replies: [] }]; await put2('docs/' + d1 + '/blocks/' + id, b); pos += 1024; }
    await put2('docs/' + d2, { id: d2, title: 'Handwriting demo', course: 'Demo', created: t, updated: t, kind: 'ink', bg: 'lines' });
    await put2('docs/' + d2 + '/blocks/bink1', { id: 'bink1', type: 'page', text: '', pos: 1024, created: t, ink: { w: 850, h: 1100, bg: 'lines', strokes: [], shapes: [] } });
    try { localStorage.setItem('nb.last', d1); } catch (e) {}
  }

  // ---------------------------------------------------------------- first visit: a welcome card, and a guided tour (also in Export → ✦ Take the tour)
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; if (el.closest('[hidden]')) return false; const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none' && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight + 4000; };
  const STEPS = [
    { sel: ['#side .newrow', '#sideBtn'], t: 'Your notes', b: 'Every note lives in this list. <b>+ Lecture</b> starts typed notes, <b>Handwritten</b> gives you pages for a stylus or mouse, and <b>Course</b> groups notes (and readings) by class.', alt: 'Tap ☰ to show your notes list.' },
    { sel: ['#scroll .blk'], t: 'Just type', b: 'A note is a list of blocks: click and type. Start a line with <code>def:</code>, <code>thm:</code>, <code>pf:</code> or <code>ex:</code> for a boxed definition, theorem, proof or example; <code>#</code> for a heading. Math: type <code>$</code>, then LaTeX or short forms such as <code>x_i/n</code>.' },
    { sel: ['#fmt [data-f="insert"]'], t: 'Insert anything', b: '<b>＋ Insert</b> (or type <code>/</code> on an empty line) adds equations, tables, pictures, theorem boxes, code, drawings and more.' },
    { sel: ['#scroll [data-g="handle"]'], t: 'Move and select blocks', b: 'Each block has a <b>⠿</b> handle on its left: drag it to move the block, click to select it (Shift-click for a range), then copy, cut, duplicate or delete. Copied blocks paste back as the same blocks.' },
    { sel: ['#fmt [data-f="comment"]'], t: 'Comments', b: 'Select some text and press <b>💬</b> to comment in the margin. Right-click a block → <b>Turn into a comment</b> to move a side thought out of the way.' },
    { sel: ['#fmt [data-f="claude"]'], t: '✦ AI help', b: 'Select something and press ✦ to have it explained, turned into an interactive, cleaned up, or a proof checked. Needs an AI key in ⚙ Settings, which is optional.' },
    { sel: ['#readBtn'], t: 'Readings', b: '📖 keeps the course’s PDFs next to your notes: highlight, comment and quote them into your notes.' },
    { sel: ['#chatBtn'], t: 'Ask about your notes', b: '<b>Ask</b> opens a chat that knows the note you are reading.' },
    { sel: ['#studyBtn', '#reviewBtn'], t: 'Study and review', b: '<b>Study</b> hides definitions and theorems so you can test yourself; <b>Review</b> turns them into flashcards.' },
    { sel: ['#exportBtn'], t: 'Export and back up', b: 'Download a PDF or Overleaf-ready LaTeX, and <b>Back up whole notebook</b> to one file. Your notes are saved in this browser automatically.' },
    { sel: ['#setBtn'], t: '⚙ Settings', b: 'Connect an AI (Claude, OpenAI or Harvard’s) and Google Drive backup here. Both are optional; the notebook works without them.' },
    { sel: ['#helpBtn'], t: 'Help any time', b: '<b>?</b> lists every shortcut. The full user guide (and this tour) are in the Export menu.' },
  ];
  css.textContent += '.wtour{position:fixed;inset:0;z-index:2100;pointer-events:none}.wtour .dim{position:fixed;inset:0;background:rgba(15,20,28,.42);pointer-events:none}.wtour .ring{position:fixed;border-radius:9px;box-shadow:0 0 0 3px var(--accent,#2f5d8a);transition:all .2s ease;pointer-events:none}.wtour .ring.none{display:none}' +
    '.wtour .card{position:fixed;pointer-events:auto;width:min(330px,calc(100vw - 24px));box-sizing:border-box;background:var(--panel,#fff);color:var(--ink,#1b2430);border:1px solid var(--line,#d9dee4);border-radius:12px;box-shadow:0 12px 40px rgba(0,0,0,.28);padding:12px 14px;font:13px/1.5 var(--f-ui,system-ui,sans-serif);transition:top .2s ease,left .2s ease}' +
    '.wtour h4{margin:0 0 4px;font-size:14.5px}.wtour p{margin:0}.wtour code{font:12px var(--f-mono,monospace);background:var(--panel-2,#f4f6f8);padding:0 3px;border-radius:4px}.wtour .alt{display:block;margin-top:4px;color:var(--muted,#667);font-size:12px}' +
    '.wtour .nav{display:flex;align-items:center;gap:6px;margin-top:10px}.wtour .nav .n{color:var(--muted,#667);font-size:11.5px;margin-right:auto}' +
    '.wtour button{padding:5px 11px;border-radius:7px;border:1px solid var(--line,#c9ced6);background:var(--panel,#fff);color:inherit;cursor:pointer;font:12.5px var(--f-ui,system-ui)}.wtour button:hover{background:var(--panel-2,#f4f6f8)}' +
    '.wtour button.go{background:var(--accent,#2f5d8a);color:var(--accent-ink,#fff);border-color:var(--accent,#2f5d8a)}.wtour button.skip{border:0;color:var(--muted,#667);padding:5px 6px}' +
    '.wdlg .welcome ul{margin:8px 0 4px;padding-left:20px}.wdlg .welcome li{margin:4px 0}.wdlg .welcome .big{display:flex;flex-direction:column;gap:6px;margin-top:12px}.wdlg .welcome .big button{padding:8px 12px;font-size:13.5px;text-align:left}';
  W.tour = (startAt) => {
    document.querySelectorAll('.wtour').forEach(x => x.remove());
    const o = document.createElement('div'); o.className = 'wtour'; o.innerHTML = '<div class="dim"></div><div class="ring"></div><div class="card" role="dialog" aria-modal="false" aria-live="polite"></div>'; document.body.appendChild(o);
    const ring = o.querySelector('.ring'), dim = o.querySelector('.dim'), card = o.querySelector('.card');
    const steps = STEPS.filter(s => s.sel.some(q => document.querySelector(q)) || document.querySelector('#barMore'));
    let i = Math.max(0, Math.min(steps.length, +startAt || 0));
    const target = (s) => { for (const q of s.sel) { const el = [...document.querySelectorAll(q)].find(vis); if (el) return { el }; } const m = document.getElementById('barMore'); return vis(m) ? { el: m, more: true } : { el: null }; };
    const place = () => {
      dim.style.clipPath = '';
      if (i >= steps.length) { ring.className = 'ring none'; card.style.left = Math.max(12, (innerWidth - card.offsetWidth) / 2) + 'px'; card.style.top = Math.max(12, (innerHeight - card.offsetHeight) / 2) + 'px'; return; }
      const tg = target(steps[i]); if (!tg.el) { ring.className = 'ring none'; card.style.left = Math.max(12, (innerWidth - card.offsetWidth) / 2) + 'px'; card.style.top = Math.max(12, (innerHeight - card.offsetHeight) / 2) + 'px'; return; }
      const r = tg.el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) { tg.el.scrollIntoView({ block: 'center' }); return requestAnimationFrame(place); }
      const big = r.height > innerHeight * 0.5, pad = 5;
      const hx = r.left - pad, hy = r.top - pad, hw = r.width + pad * 2, hh = (big ? Math.min(r.height, innerHeight * 0.5) : r.height) + pad * 2;
      ring.className = 'ring'; Object.assign(ring.style, { left: hx + 'px', top: hy + 'px', width: hw + 'px', height: hh + 'px' });
      dim.style.clipPath = 'polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ' + hx + 'px ' + hy + 'px, ' + (hx + hw) + 'px ' + hy + 'px, ' + (hx + hw) + 'px ' + (hy + hh) + 'px, ' + hx + 'px ' + (hy + hh) + 'px, ' + hx + 'px ' + hy + 'px)';
      const cw = card.offsetWidth, ch = card.offsetHeight; let top = r.bottom + 12; if (top + ch > innerHeight - 8) top = r.top - ch - 12; if (top < 8) top = Math.min(innerHeight - ch - 8, Math.max(8, r.top + 12));
      let left = r.left + r.width / 2 - cw / 2; if (r.width > 400) left = r.left + 24; card.style.left = Math.max(12, Math.min(innerWidth - cw - 12, left)) + 'px'; card.style.top = top + 'px';
    };
    const show = () => {
      if (i >= steps.length) {
        card.innerHTML = '<h4>You’re ready ✓</h4><p>Your notes save in this browser as you type. Want AI help or backups on other devices? Set them up whenever you like.</p><div class="nav"><span class="n"></span><button data-t="guide">User guide ↗</button><button data-t="set">⚙ Settings</button><button class="go" data-t="end">Start writing</button></div>';
      } else {
        const s = steps[i], tg = target(s);
        const note = !tg.el ? '' : tg.more ? '<span class="alt">On a narrow window this is in the ⋯ menu.</span>' : (s.alt && tg.el.id === 'sideBtn') ? '<span class="alt">' + s.alt + '</span>' : '';
        card.innerHTML = '<h4>' + s.t + '</h4><p>' + s.b + '</p>' + note + '<div class="nav"><span class="n">' + (i + 1) + ' of ' + steps.length + '</span><button class="skip" data-t="end">Skip</button>' + (i ? '<button data-t="back">Back</button>' : '') + '<button class="go" data-t="next">' + (i === steps.length - 1 ? 'Finish' : 'Next') + '</button></div>';
      }
      place(); const f = card.querySelector('.go'); if (f) f.focus({ preventScroll: true });
    };
    const end = () => { o.remove(); removeEventListener('resize', place); removeEventListener('scroll', place, true); document.removeEventListener('keydown', key, true); };
    const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); } else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); if (i < steps.length) { i++; show(); } } else if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); if (i > 0) { i--; show(); } } };
    card.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; const a = b.dataset.t;
      if (a === 'next') { i++; show(); } else if (a === 'back') { i--; show(); } else if (a === 'end') end();
      else if (a === 'set') { end(); W.settings(); } else if (a === 'guide') { window.open('guide.html', '_blank', 'noopener'); } });
    addEventListener('resize', place); addEventListener('scroll', place, true); document.addEventListener('keydown', key, true);
    ls.set('nb.web.welcomed', '1'); show();
  };
  W.welcome = () => {
    ls.set('nb.web.welcomed', '1');
    const d = dialog('<div class="welcome"><div style="display:flex;align-items:center;gap:8px"><h3>Welcome to Lecture Notebook 👋</h3><span style="flex:1"></span><button class="x" data-w="close" aria-label="Close">✕</button></div>' +
      '<ul><li>Take lecture notes with real math, theorem boxes, handwriting and PDFs side by side.</li><li><b>No account needed:</b> notes save in this browser as you type.</li><li><b>Optional:</b> AI help with your own key, and Google Drive backup to use your notes on other devices.</li></ul>' +
      '<div class="big"><button class="go" data-w="tour">✦ Show me around <span style="opacity:.8">(1 minute)</span></button><button data-w="set">⚙ Set up AI &amp; Google Drive</button><button data-w="close">Just start writing</button></div>' +
      '<small style="margin-top:10px">Everything is explained in the <a href="guide.html" target="_blank" rel="noopener">user guide</a>. The tour is in Export → ✦ Take the tour any time.</small></div>');
    d.addEventListener('click', (e) => { const b = e.target.closest('[data-w]'); if (!b) return; d.close(); if (b.dataset.w === 'tour') setTimeout(() => W.tour(), 60); else if (b.dataset.w === 'set') W.settings(); });
    setTimeout(() => { const b = d.querySelector('.go'); if (b) b.focus(); }, 30);
  };
  // once the notebook is on screen (and only on a first visit)
  if (!ls.get('nb.web.welcomed') && !/[?&]nowelcome\b/.test(location.search)) {
    const t0 = Date.now(); const wait = () => { const ready = document.querySelector('#scroll .blk') && !/Loading/.test((document.getElementById('saveState') || {}).textContent || '');
      if (ls.get('nb.web.welcomed')) return; if (ready || Date.now() - t0 > 8000) { if (document.body && !document.querySelector('.wdlg,.wtour')) W.welcome(); } else setTimeout(wait, 250); };
    if (document.readyState === 'complete') setTimeout(wait, 400); else addEventListener('load', () => setTimeout(wait, 400));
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
