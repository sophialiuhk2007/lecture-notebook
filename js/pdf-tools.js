/* PDF tools: opens the PDF you are reading in PDF-OS (reorder pages, merge, fill and sign, text recognition, redact, compare …) over the
   notebook, and puts what you save there back into the reading. app.js calls NBPdfTools(host) once.
     ready()      true when this copy of the notebook has PDF-OS (the folder pdfos/); without it the menu entry isn't shown
     open(R)      open the reading R (Panel.reader) in it
   PDF-OS is by @nebhron (made with Claude; its own parts are listed in pdfos/licences.txt). Its files are used exactly as they are: it runs in
   a frame, and asks its page for "downloads" and "sample" (Claude) the way it does on claude.ai. Here the notebook answers.
   Your original PDF is never written over: a save becomes the reading's marked copy (r.ann). If pages were added, removed or moved, the save
   becomes a new reading, because comments and quotes are kept by page number. Styles: css/pdf-tools.css. Tests: tests/pdf-tools.test.js. */
window.NBPdfTools = function (H) {
  'use strict';
  const { Panel, Ann, pdfjsReady, toast, esc } = H;
  const isDarkUI = () => { const t = document.documentElement.dataset.theme; return t === 'dark' || (t !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches); };
  const BASE = new URL('pdfos/', document.baseURI).href;
  let here = false, cur = null; // cur: { R, box, frame, name, bytes, then }
  fetch(BASE + 'notebook.html', { method: 'HEAD' }).then(r => { here = r.ok; }).catch(() => {});

  const own = async (cap) => { try { return await window.claude.use(cap); } catch (e) { return null; } };
  const download = async (o) => { const d = await own('downloads'); if (!d) throw { code: 'host_unavailable' }; return d.save(o); };
  const bytesOf = async (d) => d instanceof Uint8Array ? d : new Uint8Array(d instanceof ArrayBuffer ? d : await new Response(d).arrayBuffer());
  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

  // what each page says and its size: the same page can be recognised in another copy
  async function pagesOf(bytes) {
    await pdfjsReady(); const task = window.pdfjsLib.getDocument({ data: bytes.slice() }), d = await task.promise, out = [];
    try { for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i), t = await p.getTextContent(); out.push(p.view.map(Math.round).join() + '|' + t.items.map(x => x.str).join(' ').replace(/\s+/g, ' ').trim().slice(0, 400)); } } finally { task.destroy(); }
    return out;
  }
  // are the pages where they were? (a page whose words changed is fine; one that now sits where another was isn't)
  function pagesMoved(a, b) {
    if (a.length !== b.length) return true;
    const count = (l) => { const m = new Map(); l.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return m; }, A = count(a), B = count(b);
    return a.some((x, i) => b[i] !== x && A.get(x) === 1 && B.get(x) === 1);
  }

  // what PDF-OS sees as its page: saving and Claude go through the notebook
  const host = (S) => ({ use: async (cap) => cap === 'downloads' ? { save: (o) => saved(S, o) } : cap === 'sample' ? own('sample') : null });

  async function saved(S, o) {
    const isPdf = /\.pdf$/i.test(o.filename);
    if (!isPdf || S.copy) { S.copy = false; return download(o); }
    const by = await bytesOf(o.data);
    if (o.filename !== S.name) { // something else made there (a merged file, a split part): keep it, or just download it?
      const k = await choose(S, 'Where should “' + o.filename + '” go?', [['add', 'Add to my readings'], ['dl', 'Download']]);
      if (k === 'dl') return download(o); if (k !== 'add') throw { code: 'declined' };
      await Panel.addPdf([new File([by], o.filename, { type: 'application/pdf' })]); close(); return;
    }
    const back = S.leave; S.leave = false;
    if (!same(by, S.bytes)) await keep(S, by);
    if (back) { close(); reopen(S); }
  }

  async function keep(S, by) {
    const was = S.bytes; let moved = true;
    try { moved = pagesMoved(await pagesOf(was), await pagesOf(by)); } catch (e) { console.warn('pdf tools', e); }
    if (moved) {
      await Panel.addPdf([new File([by], S.R.title + ' (edited).pdf', { type: 'application/pdf' })]);
      S.added = true; toast('Saved as a new reading, because its pages changed. The first one keeps its comments.'); return;
    }
    await Panel.uploadMarks(S.R.r, S.R.ckey, by); S.bytes = by; S.changed = true;
    if (Panel._pendMarks && Panel._pendMarks.has(S.R.r.id)) throw { code: 'upstream_error' }; // (the notebook tries again by itself)
  }

  function reopen(S) { if (!S.added && S.changed) Panel.openReader(S.R.r, S.page, S.at); }

  function choose(S, q, opts) {
    const el = S.box.querySelector('.ptask'); if (S.answer) S.answer(null);
    el.innerHTML = '<span>' + esc(q) + '</span>' + opts.map(([k, t]) => '<button class="btn" data-pt-k="' + k + '">' + esc(t) + '</button>').join('') + '<button class="btn" data-pt-k="">Cancel</button>'; el.hidden = false; el.querySelector('button').focus();
    return new Promise(res => { S.answer = (k) => { S.answer = null; el.hidden = true; res(k); }; el.onclick = (e) => { const b = e.target.closest('[data-pt-k]'); if (b) S.answer(b.dataset.ptK); }; });
  }

  function close() { const S = cur; if (!S) return; cur = null; if (S.answer) S.answer(null); S.box.remove(); document.body.classList.remove('pdftools'); if (S.focus && S.focus.isConnected) S.focus.focus(); }

  async function pressSave(S, how) {
    const busy = () => { const e = S.frame.contentDocument && S.frame.contentDocument.getElementById('busy'); return e && !e.hidden; };
    for (let i = 0; i < 1200 && cur === S && busy(); i++) await new Promise(r => setTimeout(r, 100)); // (a change still being made is waited for, not left out)
    if (cur !== S) return;
    const b = S.frame.contentDocument && S.frame.contentDocument.getElementById('save');
    if (!b || b.disabled) { toast('PDF-OS has no PDF open to save.'); return; }
    S.copy = how === 'copy'; S.leave = how === 'leave'; b.click();
  }

  async function open(R) {
    if (cur || !R || !R.reg) return; const focus = document.activeElement;
    let bytes; try {
      if (R.dirty || R.saving) await Panel.saveMarks(R, true);
      const X = R.reg.getPlugin('export').provides(), D = X.forDocument ? X.forDocument(R.docId) : X;
      bytes = new Uint8Array(await new Promise((res, rej) => D.saveAsCopy().wait(res, rej)));
    } catch (e) { console.warn('pdf tools', e); toast('Couldn’t open this PDF in PDF-OS.'); return; }
    const box = document.createElement('div'); box.className = 'ptools'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'PDF tools');
    box.innerHTML = '<div class="ptbar"><button class="btn go" data-pt="leave">Save and go back</button><button class="btn" data-pt="close">Leave without saving</button><b class="ptname">' + esc(R.title) + '</b><button class="btn" data-pt="copy">Download a copy</button></div><div class="ptask" role="alertdialog" hidden></div><iframe title="PDF-OS"></iframe><p class="ptwait" role="status">Opening PDF-OS…</p>';
    const S = cur = { R, box, frame: box.querySelector('iframe'), bytes, focus, page: Panel.page, at: R.page, name: String(R.title || 'reading').replace(/[\\/:*?"<>|\x00-\x1f]/g, '-').replace(/\.pdf$/i, '') + '.pdf' };
    box.querySelector('.ptbar').onclick = (e) => { const b = e.target.closest('[data-pt]'); if (!b) return; if (b.dataset.pt === 'close') { close(); reopen(S); } else pressSave(S, b.dataset.pt); };
    document.body.append(box); document.body.classList.add('pdftools'); box.querySelector('.ptbar button').focus();
    try {
      try { if (!localStorage.getItem('pdf-os-look-v1')) localStorage.setItem('pdf-os-look-v1', JSON.stringify(isDarkUI() ? 'dark' : 'light')); } catch (e) {}
      window.__pdfosHost = host(S); // (pdfos/notebook.html is PDF-OS's index.html plus one line that picks this up before it starts)
      const up = new Promise((ok, no) => { S.frame.onload = ok; setTimeout(() => no(new Error('PDF-OS did not load')), 60000); });
      S.frame.src = BASE + 'notebook.html'; await up; if (cur !== S) return;
      const w = S.frame.contentWindow, d = w.document;
      const until = async (f) => { for (let i = 0; i < 600 && cur === S; i++) { if (f()) return; await new Promise(r => setTimeout(r, 100)); } if (cur === S) throw new Error('PDF-OS did not answer'); };
      await until(() => d.querySelector('[data-job]')); // (its first page is up, so it is listening for files)
      if (cur !== S) return;
      const dt = new w.DataTransfer(); dt.items.add(new w.File([bytes], S.name, { type: 'application/pdf' }));
      d.body.dispatchEvent(new w.DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
      await until(() => { const b = d.getElementById('save'); return d.getElementById('pages') && b && !b.disabled; });
      if (cur === S) box.querySelector('.ptwait').remove();
    } catch (e) { console.warn('pdf tools', e); if (cur === S) { close(); toast('PDF-OS couldn’t start. Your PDF is unchanged.'); } }
  }
  return { ready: () => here, open, pagesMoved, close };
};
