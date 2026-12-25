// A small course to test Recall with, and a page whose calls to Claude are answered by the test itself.
const { chromium } = require('playwright');
const T = '2026-11-20T10:00:00.000Z';
const block = (id, type, text, o) => Object.assign({ id, type, text, created: T }, o);
const doc = (id, title, blocks, o) => { const out = { ['docs/' + id]: Object.assign({ id, title, course: 'PDE', created: T, updated: T, order: 1, date: '2026-11-' + (10 + id.charCodeAt(1) % 10) }, o) }; blocks.forEach((b, i) => { out['docs/' + id + '/blocks/' + b.id] = Object.assign({ pos: (i + 1) * 1024 }, b); }); return out; };
exports.docs = () => Object.assign({},
  doc('l1', 'Lecture 1: the heat equation', [
    block('h1', 'h2', 'Heat flow'),
    block('p1', 'p', 'We write $u(t,x)$ for the temperature. Heat moves from hot to cold, at a rate given by ==the gradient of the temperature, with a minus sign==.'),
    block('d1', 'box', 'The *heat equation* with diffusivity $k>0$ is\n$$u_t = k u_{xx}.$$', { kind: 'def', title: 'Heat equation' }),
    block('t1', 'box', 'If $u$ is continuous on $[0,T]\\times[0,L]$ and solves the heat equation inside, its maximum is attained at $t=0$ or on the sides $x=0$, $x=L$.', { kind: 'thm', title: 'Maximum principle' }),
    block('pf', 'box', 'Look at $v = u + \\epsilon x^2$ and suppose the maximum is inside. Then $v_t \\geq 0$ and $v_{xx} \\leq 0$ there, a contradiction.', { kind: 'proof' }),
    block('h2', 'h2', 'Fundamental solution'),
    block('p2', 'p', 'Try a solution that depends only on $x/\\sqrt{t}$, and normalise the total heat to one:'),
    block('m1', 'math', 'G(t,x) = 1/sqrt(4 pi k t) e^(-x^2/(4kt))'),
    block('p3', 'p', 'For initial data $f$ the solution is the average of $f$ against $G$, so it is smooth for every $t>0$.', { marks: { star: true } }),
    block('w1', 'box', 'Heat has infinite speed of propagation: $G(t,x)>0$ for every $x$ as soon as $t>0$.', { kind: 'warn', title: 'Infinite speed' })
  ]),
  doc('l2', 'Lecture 2: energy methods', [
    block('e1', 'h2', 'Energy'),
    block('e2', 'box', 'The energy of a solution is $E(t) = \\frac12\\int_0^L u^2\\,dx$.', { kind: 'def', title: 'Energy' }),
    block('e3', 'box', 'With zero boundary values $E(t)$ never increases, because $E\'(t) = -k\\int_0^L u_x^2\\,dx \\leq 0$.', { kind: 'prop', title: 'Energy decays' }),
    block('e4', 'box', 'Two solutions with the same data are equal.', { kind: 'cor', title: 'Uniqueness' })
  ]),
  doc('l3', 'Lecture 3: the wave equation', [block('w3', 'h2', 'Waves'), block('w4', 'p', 'The wave equation is $u_{tt} = c^2 u_{xx}$.')]));
exports.SPINE = { at: T, lede: 'Heat spreads and its maximum never grows.', remember: 'Heat only averages.', core: { q: 'Why can the maximum not grow?', ref: 'At an inside maximum $u_{xx} \\leq 0$.' },
  claims: [{ id: 's1', title: 'Heat flows down the gradient', plain: ['Heat goes from hot to cold.', 'The rate is minus the gradient.'], math: 'The law is $q = -k u_x$.', refs: ['p1', 'd1'], tempting: 'That $q$ has the sign of $u_x$.', check: { q: 'What sign?', ref: 'Minus.' } }, { id: 's2', title: 'The maximum sits on the edge', plain: ['The maximum is at the start or on the sides.'], math: '', refs: ['t1'] }] };
exports.ANSWERS = { s2: [{ a: 'the max is attained at t = 0 or on the sides', v: 'right', at: T }], s1: [{ a: 'heat goes from hot to cold', v: 'partly', missing: 'Say the rate: $-k u_x$.', at: T }] };
// ai: (prompt) => reply text; every prompt is kept in page.asked
exports.open = async (o = {}) => {
  const url = process.env.NB_URL || o.url || 'http://localhost:8104/';
  const b = await chromium.launch(), c = await b.newContext({ viewport: { width: 1360, height: 850 }, colorScheme: o.dark ? 'dark' : 'light', permissions: ['clipboard-read', 'clipboard-write'], acceptDownloads: true, ...(o.ctx || {}) });
  await c.addInitScript(() => { localStorage.setItem('nb.web.welcomed', '1'); localStorage.setItem('nb.web.anthropicKey', 'sk-ant-test'); });
  const g = await c.newPage(); g.errs = []; g.asked = []; g.on('pageerror', e => g.errs.push(String(e.stack || e).slice(0, 500)));
  await c.route(/api\.anthropic\.com/, async r => {
    if (!/messages/.test(r.request().url())) return r.fulfill({ json: { data: [] } });
    const q = JSON.parse(r.request().postData()); const last = q.messages[q.messages.length - 1].content; const p = typeof last === 'string' ? last : last.map(x => x.text || '').join('\n'); g.asked.push(p);
    const say = await (g.ai || (() => 'no answer set'))(p); if (say == null) return r.fulfill({ status: 500, json: { type: 'error', error: { type: 'api_error', message: 'down' } } });
    const ev = (t, d) => 'event: ' + t + '\ndata: ' + JSON.stringify(Object.assign({ type: t }, d)) + '\n\n'; const cut = Math.ceil(say.length / 2);
    r.fulfill({ contentType: 'text/event-stream', body: ev('message_start', { message: { id: 'm', model: 'x', role: 'assistant', content: [], usage: {} } }) + ev('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) + [say.slice(0, cut), say.slice(cut)].map(t => ev('content_block_delta', { index: 0, delta: { type: 'text_delta', text: t } })).join('') + ev('content_block_stop', { index: 0 }) + ev('message_delta', { delta: { stop_reason: 'end_turn' }, usage: {} }) + ev('message_stop', {}) });
  });
  g.ready = async () => { await g.waitForFunction(() => window.NB && window.NB.state.docs.size && document.querySelector('#blocks .bx')); await g.waitForTimeout(500); };
  await g.goto(url); await g.ready();
  g.seed = async (docs) => { await g.evaluate(d => window.__web.restoreData({ docs: d, blobs: {} }), docs); await g.reload(); await g.ready(); };
  g.go = async (id, view) => { await g.evaluate(([i, v]) => { window.NB.openDoc(i); if (v) window.NB.setNoteView(v); }, [id, view]); await g.waitForTimeout(500); };
  g.sheet = (id, k) => g.evaluate(async ([i, k]) => window.NB.study.get(i, k), [id || 'l1', k || 'recall']);
  if (o.docs !== null) await g.seed(o.docs || exports.docs());
  return { b, c, g };
};
