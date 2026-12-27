// Help. The panel in the app (?) and the User guide page (guide.html) show the same topics from here.
// A topic is small pictures of the real screen (PIC) and rows. A row is: what you do, then what you get, shown as the real thing.
// No icons for decoration, and as few words as possible (tests/help.test.js counts them). To add something, add it to TOPICS.
window.NBHelp = (function () {
  'use strict';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const KEYS = { '⌘': mac ? '⌘' : 'Ctrl', '⇧': mac ? '⇧' : 'Shift', '⌥': mac ? '⌥' : 'Alt' };

  // ---- pictures, 180 × 76: q quiet line, a accent line, s a sheet or menu, f pale accent, g solid accent
  const P = (d, c) => '<path' + (c ? ' class="' + c + '"' : '') + ' d="' + d + '"/>';
  const R = (x, y, w, h, c, r) => '<rect class="' + (c || 's') + '" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r == null ? 5 : r) + '"/>';
  const T = (x, y, s, c) => '<text class="' + (c || '') + '" x="' + x + '" y="' + y + '">' + esc(s) + '</text>';
  const O = (x, y, r, c) => '<circle class="' + (c || 's') + '" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
  const lines = (x, y, ws, gap) => P(ws.map((w, i) => 'M' + x + ' ' + (y + i * (gap || 9)) + 'h' + w).join(''), 'q');
  const hand = (x, y) => P('M' + x + ' ' + y + 'v14l3.500-3.200 2.500 5.400 2.800-1.300-2.500-5.300h4.700z', 'cur');
  const go = (x, y) => P('M' + x + ' ' + y + 'h14m-5-5 5 5-5 5', 'a');
  const grip = (x, y) => [0, 5, 10].map(d => O(x, y + d, 1.2, 'dot') + O(x + 5, y + d, 1.2, 'dot')).join('');
  const PIC = {
    make: R(10, 6, 122, 24, 'g', 6) + P('M108 6v24', 'cut') + P('m116 16 4 4 4-4', 'on') + T(59, 22, 'New note', 'on c') + R(74, 34, 98, 38) + T(82, 49, 'Course') + T(82, 64, 'Handwritten') + hand(121, 21),
    ask: T(8, 21, 'by the', 'b') + R(48, 8, 72, 18, 'hl', 2) + T(84, 21, 'tower rule', 'b c') + R(134, 5, 40, 24, 'g', 6) + T(154, 21, 'Ask', 'on c') + P('M82 38v-7m-4 4 4-4 4 4', 'a') + R(8, 40, 164, 30) + T(17, 59, 'It averages in two steps…', 'm'),
    beside: R(6, 5, 168, 66) + P('M6 24h168M92 24v47', 'q') + T(147, 18, 'Reading', 'z c') + T(16, 40, 'My notes', 'b') + lines(16, 50, [62, 48]) + R(110, 30, 46, 41, 'pg', 0) + T(133, 43, 'PDF', 'm c') + lines(117, 53, [32, 24]),
    move: grip(10, 14) + R(26, 6, 146, 26, 'th', 6) + T(36, 23, 'Theorem 1', 'b z') + R(26, 44, 146, 26, 'dash', 6) + P('M12.500 34v24m-5-5 5 5 5-5', 'a') + hand(16, 21),
    menu: R(6, 8, 60, 60, 'th') + lines(14, 22, [40, 40, 40, 40], 11) + R(46, 8, 128, 60) + T(56, 25, 'Ask') + T(118, 25, 'Mark') + T(56, 42, 'Lost here') + T(118, 42, 'Turn into') + T(56, 59, 'Comment') + T(118, 59, 'Copy') + hand(34, 2),
    more: R(142, 2, 30, 18, 'f') + T(157, 14, '•••', 'z c') + R(8, 24, 164, 50) + [['Find', 'Show', 'Beside'], ['Scratch', 'Claude', 'Export'], ['Versions', 'Settings', 'Help']].map((r, i) => r.map((w, k) => T(16 + k * 56, 39 + i * 14.5, w)).join('')).join(''),
    scrub: P('M8 44c6-26 14 10 22-14s10 18 18 4 8 10 14 2', 'ink') + P('m10 50 10-28 6 28 10-28 6 28 10-28 6 28 8-24', 'a') + go(84, 38) + R(112, 18, 60, 40, 'dash'),
    snap: P('M12 58C18 44 30 26 39 16c8 12 18 26 26 41-18 3-34-1-52 2', 'ink') + go(80, 38) + P('m106 60 30-46 30 46z', 'a'),
    circle: P('M34 42c6-22 12 8 20-12s10 16 18 4 8 8 14 2', 'ink') + P('M60 14c34-4 50 8 46 24S76 62 50 60 14 48 20 32s22-16 44-18', 'lasso') + P('M122 20h44v26h-26l-9 8v-8h-9z') + T(144, 39, '?', 'z c big'),
    tap: O(40, 34, 9, 'f') + O(66, 26, 9, 'f') + P('M26 34a14 14 0 0 1 14-14M52 26a14 14 0 0 1 14-14', 'a') + go(90, 38) + P('M128 28 118 38l10 10', 'a') + P('M118 38h26a11 11 0 0 1 0 22h-8', 'a'),
    pens: O(58, 16, 7, 'ink1') + O(58, 16, 11, 'a0') + O(88, 16, 7, 'ink2') + O(118, 16, 7, 'ink3') + R(28, 34, 124, 38) + P('M40 53h16', 'w1') + P('M68 53h16', 'w2') + P('M96 53h16', 'w3') + P('M124 53h16', 'w4') + hand(60, 18),
    typed: P('M8 50V24m0 26h14M29 42h11c0-10-11-10-11 0s8 10 11 5M46 34v16m-5-12h10M60 30l14 20m0-20L60 50', 'ink') + go(84, 40) + T(108, 45, 'Let X…', 'b big'),
    drop: R(76, 6, 98, 64, 'dash') + lines(88, 22, [74, 60, 74, 44], 12) + R(8, 14, 38, 48, 'pg', 2) + T(27, 42, 'PDF', 'z c') + go(54, 38),
    words: R(6, 4, 168, 24) + O(16, 16, 4, 'hl') + T(24, 20, 'Highlight', 'sm') + T(74, 20, 'Quote in notes', 'sm') + T(149, 20, 'Ask', 'sm') + R(30, 35, 104, 12, 'hl', 2) + lines(12, 41, [156, 156, 110], 13),
    box: R(28, 4, 124, 40, 'dash') + P('M42 36c20 0 24-26 46-26s26 26 48 26', 'ink') + R(38, 49, 112, 24) + T(48, 65, 'Ask', 'sm') + T(78, 65, 'Put in notes', 'sm'),
    pick: ['Theorem 1', 'Key formula', 'Remark'].map((w, i) => R(10, 6 + i * 23, 14, 14, i < 2 ? 'g' : 's', 3) + (i < 2 ? P('m13.500 ' + (13 + i * 23) + ' 3 3 5-6', 'on') : '') + T(34, 17.5 + i * 23, w, 'b')).join(''),
    line: R(6, 8, 168, 60) + T(18, 31, 'Tower rule', 'b bold') + T(18, 53, 'Average in two steps', 'b it') + P('M141 41v15', 'a'),
    test: R(6, 4, 168, 40) + T(18, 28, 'Tower rule', 'b bold') + R(98, 17, 66, 14, 'f', 3) + [['Space', 6, 'show', 45], ['1', 94, '✗', 24], ['2', 138, '✓', 24]].map(([k, x, w, d]) => R(x, 52, k === 'Space' ? 40 : 19, 20, 'key', 4) + T(x + (k === 'Space' ? 20 : 9.500), 66, k, 'c') + T(x + d, 66, w, 'z')).join('')
  };

  // ---- topics. figs: pictures, each p with its name t · rows: what you do (k keys, w what you type, at where), then what you get (m math, h a piece of the page, or just t)
  // f: more words to find it by · g: more names for the same row, to find by · web: not in the claude.ai edition, which has no Drive and needs no key
  const box = (kind, name) => '<span class="hb" style="--c:var(--k-' + kind + ');--b:var(--k-' + kind + '-soft)">' + name + '</span>';
  const NEW = ['New note ▾'], SET = ['⋯', 'Settings'];
  const TOPICS = [
    { id: 'start', name: 'Start', figs: [
      { t: 'New', p: 'make', f: 'note create lecture course folder organize handwritten paper' },
      { t: 'Ask', p: 'ask', k: ['⌘', 'J'], f: 'ai chat explain question claude words' },
      { t: 'Read beside notes', p: 'beside', f: 'pdf slides book split side panel' },
      { t: 'Move', p: 'move', f: 'drag handle block reorder' },
      { t: 'Block menu', p: 'menu', k: ['right-click'], f: 'lost here confused turn into change type convert mark comment copy' },
      { t: 'All tools', p: 'more', f: 'menu settings export find help versions' }], rows: [] },
    { id: 'math', name: 'Math', rows: [
      { t: 'Math', w: '$…$', m: 'x^2', f: 'formula equation inline latex dollar start end mk' },
      { t: 'Large equation', w: '$$ ␣', m: '\\textstyle\\sum x_i\\quad\\small(1)', f: 'display numbered dm' },
      { t: 'All symbols', k: ['⌘', ';'], h: '<span class="hsym">∑ θ ∞ ⚡\uFE0E</span>', f: 'palette greek letters shortcuts quick forms list xsq 3rt sq sr rt cb invs' },
      { t: 'Next gap', k: ['Tab'], h: '<span class="hsym"><i class="slot"></i> → <i class="slot on"></i></span>', f: 'jump step out placeholder empty place' },
      { t: 'Fraction', m: '\\frac{a+b}{2}', w: '(a+b)/2', f: 'divide over' },
      { t: 'Subscript, power', m: 'x^2,\\ x_1', w: 'xsq, x1', quick: 1, f: 'x_i^2 sq sr cb invs shortcut index exponent superscript squared' },
      { t: 'Root', m: '\\sqrt{3},\\ \\sqrt{n}', w: '3rt, sqrt(n)', quick: 1, f: 'rt shortcut square' },
      { t: 'Sum', m: '\\sum_{i=1}^{n} x_i', w: 'sum_(i=1)^n x_i', f: 'series sigma total' },
      { t: 'Integral', m: '\\int_0^1 x^2\\,dx', w: 'int_0^1 x^2 dx', f: 'integrate area' },
      { t: 'Limit', m: '\\lim_{n \\to \\infty} a_n', w: 'lim_(n -> oo) a_n', f: 'infinity arrow tends' },
      { t: 'Greek', m: '\\alpha,\\ \\theta', w: ';a  theta', f: 'letters alpha beta mu sigma' },
      { t: 'Hat and bar', m: '\\hat{x},\\ \\bar{x}', w: 'xhat, xbar', quick: 1, f: 'hat(theta) tilde shortcut mean estimator accent average' },
      { t: 'Distribution', m: 'X \\sim N(\\mu, \\sigma^2)', w: 'X ~ N(mu, sigma^2)', f: 'normal distributed as' },
      { t: 'Compare', m: 'x \\ge 0,\\ a \\ne b', w: 'x >= 0, a != b', f: 'less greater equal inequality not' },
      { t: 'Sets', m: 'x \\in \\mathbb{R}', w: 'x in RR', f: 'real numbers element union' },
      { t: 'Matrix', m: '\\left(\\begin{smallmatrix}1&2\\\\3&4\\end{smallmatrix}\\right)', w: 'pmat22 ␣', f: 'vector array mat23 grid' },
      { t: 'In words', m: '\\mathbb{E}[X]', w: 'mean of X', f: 'english natural language say expected value' },
      { t: 'Undo auto math', k: ['⌫'], h: '<span class="hsym"><i>x</i><sub>1</sub> → x_1</span>', f: 'backspace automatic stop words' }] },
    { id: 'blocks', name: 'Blocks', rows: [
      { t: 'All blocks', w: '/', f: 'insert menu type kinds' },
      { t: 'Definition', h: box('def', 'Definition 1'), w: 'def:' },
      { t: 'Theorem', h: box('thm', 'Theorem 1'), w: 'thm:', f: 'prop: lem: cor: proposition lemma corollary result' },
      { t: 'Proof', h: box('rmk', 'Proof'), w: 'pf:' },
      { t: 'Example', h: box('ex', 'Example 1'), w: 'ex:', f: 'exercise:' },
      { t: 'Remark', h: box('rmk', 'Remark'), w: 'rmk:', f: 'intu: motiv: intuition motivation' },
      { t: 'Warning', h: box('warn', 'Watch out'), w: 'warn:', f: 'fix: correction error' },
      { t: 'Question for teacher', h: '<span class="hb" style="--c:var(--ask);--b:var(--ask-soft)">Question</span>', w: 'ask:' },
      { t: 'Heading', h: '<span class="hh">Heading</span>', w: '#  ##  ###', f: 'title section outline h1 h2 h3' },
      { t: 'Table', h: '<span class="htab"><i>a</i><i>b</i><i>1</i><i>2</i></span>', w: '|', f: 'grid rows columns' },
      { t: 'Code', h: '<code class="hcode"><b>def</b> f(x):</code>', w: '```python', f: 'program r' },
      { t: 'Drawing', w: 'draw:', f: 'sketch diagram shapes arrows ink' },
      { t: 'Line', h: '<span class="hrule"></span>', w: '---', f: 'divider separator' },
      { t: 'New block', k: ['⌘', '↵'], f: 'enter insert below' }] },
    { id: 'text', name: 'Text', rows: [
      { t: 'Bold', h: '<b class="big">bold</b>', k: ['⌘', 'B'], f: '*bold* strong' },
      { t: 'Italic', h: '<em class="big">italic</em>', k: ['⌘', 'I'], f: '_italic_ emphasis' },
      { t: 'Underline', h: '<u class="big">underline</u>', k: ['⌘', 'U'], f: '__line__' },
      { t: 'Highlight', h: '<mark class="big hlm">highlight</mark>', k: ['⌘', '⇧', 'H'], f: '==key idea== colour color yellow green' },
      { t: 'Superscript', h: '<span class="big">x<sup>2</sup></span>', k: ['⌘', '.'], f: 'power raise' },
      { t: 'Subscript', h: '<span class="big">x<sub>1</sub></span>', k: ['⌘', ','], f: 'lower index' },
      { t: 'List', h: '<span class="big">• one</span>', w: '- one', f: 'bullet numbered 1. checklist todo []' },
      { t: 'Link', h: '<span class="big hln">Theorem 3</span>', w: 'Theorem 3', f: '@ reference cite equation eq def section §' },
      { t: 'Comment', h: '<span class="hsym"><mark class="hlm">word</mark> <span class="hcm">why?</span></span>', k: ['⌘', '⇧', 'M'], f: 'margin note reply' },
      { t: 'Mark a block', h: '<span class="hsym">☑ ★ ?</span>', k: ['⌘', '⇧', 'K'], f: 'to-do todo important check star exam ask error' }] },
    { id: 'pen', name: 'Pen', figs: [
      { t: 'Erase', p: 'scrub', f: 'scribble eraser rub out delete cross scratch' },
      { t: 'Hold still: neat shape', p: 'snap', f: 'triangle arrow line circle box diamond straight' },
      { t: 'Circle, then ask', p: 'circle', f: 'lasso claude comment question handwriting' },
      { t: '2-finger tap: undo', p: 'tap', f: 'touch ipad gesture' },
      { t: 'Click a pen again', p: 'pens', f: 'options colour color thickness width saved three' },
      { t: 'Convert', p: 'typed', k: ['right-click'], f: 'typed notes handwriting recognize ocr' }], rows: [
      { t: 'Handwritten note', at: NEW, f: 'handwriting paper stylus apple pencil ipad draw' },
      { t: 'Eraser options', at: ['Eraser 2×'], f: 'part stroke size highlighter only' },
      { t: 'Full screen', at: ['⤢'], f: 'large ipad window' },
      { t: 'Add a page', at: ['Page number', '＋'], f: 'new page' },
      { t: 'Scratch paper', at: ['⋯', 'Scratch'], f: 'rough work beside' }] },
    { id: 'read', name: 'PDF', figs: [
      { t: 'Drag it in', p: 'drop', f: 'add a pdf upload reading slides book' },
      { t: 'Select words', p: 'words', f: 'highlight mark annotate quote in notes cite copy page link' },
      { t: 'Drag a box', p: 'box', f: 'figure picture formula screenshot crop ask' }], rows: [] },
    { id: 'recall', name: 'Recall', figs: [
      { t: 'Pick', p: 'pick', f: 'make cards study sheet flashcards suggest exam review' },
      { t: 'Use your words', p: 'line', f: 'write summary cue check my line' },
      { t: 'Test me', p: 'test', f: 'quiz answers knew it not yet space' }], rows: [
      { t: 'Full course', at: ['Recall', 'All of …'], f: 'exam print all of a course' },
      { t: 'Your open questions', at: ['After class'], f: 'todo lost review got it marks' }] },
    { id: 'more', name: 'More', rows: [
      { t: 'PDF, LaTeX', at: ['⋯', 'Export'], f: 'print share send download overleaf homework hand in tex' },
      { t: 'Clean up, visuals', at: ['⋯', 'Claude'], f: 'fix summarize outline write tidy picture animation diagram plot graph' },
      { t: 'Save file', at: SET, f: 'backup zip restore export copy' },
      { web: 1, t: 'Sync with Google', at: SET, f: 'back up to drive backup cloud blocked sign in login gmail pop-up load second device sync ipad phone' },
      { web: 1, t: 'Connect an AI', at: SET, f: 'api key openai gpt harvard anthropic claude cost money' },
      { t: 'Old versions', at: ['⋯', 'Versions'], f: 'old version restore undo history' },
      { t: 'Import LaTeX', at: NEW, f: 'open tex file problem set' },
      { web: 1, t: 'iPad app', at: ['Share', 'Home Screen'], f: 'put add install phone' },
      { t: 'Notes are saved here', at: [window.__web && window.__web.app ? 'This device' : 'This browser'], f: 'automatic save storage where are my notes lost missing private privacy account server security data' }] },
    { id: 'keys', name: 'Keys', rows: [
      { t: 'Undo', k: ['⌘', 'Z'], f: 'back mistake' }, { t: 'Redo', k: ['⌘', '⇧', 'Z'] }, { t: 'Find', k: ['⌘', 'F'], f: 'search replace' },
      { t: 'Ask', k: ['⌘', 'J'] }, { t: 'Note list', k: ['⌘', '\\'], f: 'sidebar show hide' }, { t: 'Help', k: ['?'], f: 'shortcuts' },
      { t: 'Close the block', k: ['Esc'], f: 'leave stop editing' }, { t: 'New block', k: ['⌘', '↵'] },
      { t: 'Move', k: ['⌥', '↑↓'], f: 'reorder up down block' }, { t: 'Select more', k: ['⇧', 'click'], f: 'range several multiple blocks' },
      { t: 'Select all', k: ['⌘', 'A', 'A'], f: 'everything' }, { t: 'Duplicate', k: ['⌘', 'D'], f: 'repeat copy' }] }];
  const app = !!(window.__web && window.__web.app); // the App Store app: no “add to Home Screen”, no second page
  let art = window.__art; try { art = art || window.parent.__art; } catch (e) {}
  const phone = matchMedia('(hover:none)').matches; // no keys there, so none are shown
  if (phone) for (const x of TOPICS) { for (const c of x.figs || []) { if (c.p === 'menu') c.k = ['⋯']; else delete c.k; } x.rows = x.rows.filter(c => !c.k); } if (phone) TOPICS.pop();
  for (const x of TOPICS) { x.rows = x.rows.filter(c => !(c.web && art) && !(app && c.t === 'iPad app')); for (const c of [...(x.figs || []), ...x.rows]) c.in = x; }
  const every = TOPICS.flatMap(x => [...(x.figs || []), ...x.rows]).filter((c, i, L) => L.findIndex(d => d.t === c.t) === i);

  const math = t => { try { return window.katex.renderToString(t, { throwOnError: false }); } catch (e) { return esc(t); } };
  const keys = k => '<span class="hk">' + k.map(x => '<kbd>' + esc(KEYS[x] || x) + '</kbd>').join('') + '</span>';
  const fig = c => '<li class="hf"><svg viewBox="0 0 180 76" aria-hidden="true">' + PIC[c.p] + '</svg><div><b class="ht">' + esc(c.t) + '</b>' + (c.k ? keys(c.k) : '') + '</div></li>';
  const row = c => '<li class="hc"><div class="hd">' + (c.k ? keys(c.k) : c.w ? '<code class="hw">' + esc(c.w) + '</code>' : '<span class="hs">' + esc(c.at.join(' › ')) + '</span>') + '</div>' +
    (c.m || c.h ? '<div class="hr">' + (c.m ? math(c.m) : c.h) + '<b class="ht sr">' + esc(c.t) + '</b></div>' : '<b class="ht">' + esc(c.t) + '</b>') + '</li>'; // (.sr: the real thing says it; the name is for screen readers)
  // every word you type must start a word of the row (its name counts most, then its keys and typing, then the hidden words)
  function search(q) {
    const norm = s => s.toLowerCase(), qs = norm(q).trim().split(/\s+/).filter(Boolean), out = [];
    for (const c of every) {
      const name = norm(c.t), typed = norm([c.w || '', (c.at || []).join(' ')].join(' ')), rest = norm([c.f || '', c.in.name].join(' '));
      let n = 0; const hit = (s, w) => s.startsWith(w) || s.split(/[\s,()]+/).some(x => x.startsWith(w));
      if (qs.every(w => { const v = hit(name, w) ? 4 : hit(typed, w) ? 3 : hit(rest, w) ? 1 : 0; n += v; return v; })) out.push([n, c]);
    }
    return out.sort((a, b) => b[0] - a[0]).map(x => x[1]);
  }

  let last = 'start';
  // el: the box to fill. o.close: what ✕ does (no ✕ without it) · o.starter: opens the “Start here” note · o.guide: a link to the full page
  function mount(el, o) {
    o = o || {}; let q = '';
    el.classList.add('nbhelp');
    el.innerHTML = '<div class="hbar"><div class="htabs" role="tablist" aria-label="Topics">' + TOPICS.map(x => '<button role="tab" data-h="' + x.id + '">' + x.name + '</button>').join('') + '</div>' +
      '<input type="search" class="hq" placeholder="Search" aria-label="Search help" spellcheck="false" autocomplete="off">' + (o.close ? '<button class="hx" aria-label="Close" title="Close (Esc)">✕</button>' : '') + '</div><div class="hcards" tabindex="-1"></div>';
    const list = el.querySelector('.hcards'), inp = el.querySelector('.hq'), tabs = [...el.querySelectorAll('[data-h]')];
    const paint = () => {
      const find = q.trim(), x = TOPICS.find(x => x.id === last), L = find ? search(q) : [], figs = find ? L.filter(c => c.p) : x.figs || [], rows = find ? L.filter(c => !c.p) : x.rows;
      list.innerHTML = (figs.length ? '<ul class="hfigs">' + figs.map(fig).join('') + '</ul>' : '') + (rows.length ? '<ul class="hrows' + (!find && last === 'math' ? ' wide' : '') + '" style="--n:' + Math.ceil(rows.length / 2) + '">' + rows.map(row).join('') + '</ul>' : '') + (find && !L.length ? '<p class="hnone">No result</p>' : '') +
        (!find && last === 'start' && (o.starter || o.guide && !app && !window.__art) ? '<p class="hfoot">' + (o.starter ? '<button class="hstart">Try it</button>' : '') + (o.guide && !app && !window.__art ? '<a href="guide.html" target="_blank" rel="noopener">Full page</a>' : '') + '</p>' : '');
      if (list.querySelector('.hstart')) list.querySelector('.hstart').onclick = o.starter;
      list.scrollTop = 0;
      for (const b of tabs) { const on = !find && b.dataset.h === last; b.setAttribute('aria-selected', on); b.tabIndex = on || (find && b === tabs[0]) ? 0 : -1; }
    };
    const pick = id => { last = id; q = inp.value = ''; paint(); if (o.hash) { try { history.replaceState(null, '', '#' + id); } catch (e) {} } };
    tabs.forEach((b, i) => { b.onclick = () => pick(b.dataset.h);
      b.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n.dataset.h); n.focus(); }; });
    inp.oninput = () => { q = inp.value; paint(); };
    inp.onkeydown = e => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); e.preventDefault(); q = inp.value = ''; paint(); } };
    if (o.close) el.querySelector('.hx').onclick = o.close;
    if (o.topic && TOPICS.some(x => x.id === o.topic)) last = o.topic;
    paint();
    return { pick, focus: () => inp.focus({ preventScroll: true }) };
  }
  return { mount, search, TOPICS };
})();
