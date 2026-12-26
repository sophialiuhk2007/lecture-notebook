// Help. The panel in the app (?) and the User guide page (guide.html) show the same cards from here.
// One topic at a time, a picture on each card, and a search over all of them. Words follow Simplified Technical English:
// one instruction in a sentence, short, active. To add something, add a card to TOPICS.
window.NBHelp = (function () {
  'use strict';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const KEYS = { '⌘': mac ? '⌘' : 'Ctrl', '⇧': mac ? '⇧' : 'Shift', '⌥': mac ? '⌥' : 'Alt' };

  // ---- drawings, 96 × 52. q quiet, a accent line, f pale accent, g solid accent, s panel, n solid ink, t accent letters
  const svg = d => '<svg viewBox="0 0 96 52" aria-hidden="true">' + d + '</svg>';
  const P = (d, c) => '<path' + (c ? ' class="' + c + '"' : '') + ' d="' + d + '"/>';
  const R = (x, y, w, h, c, r) => '<rect' + (c ? ' class="' + c + '"' : '') + ' x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + (r == null ? 3 : r) + '"/>';
  const T = (x, y, s, c) => '<text class="' + (c || 't') + '" x="' + x + '" y="' + y + '">' + esc(s) + '</text>';
  const O = (x, y, r, c) => '<circle' + (c ? ' class="' + c + '"' : '') + ' cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
  const lines = (x, y, ws, gap) => P(ws.map((w, i) => 'M' + x + ' ' + (y + i * (gap || 8)) + 'h' + w).join(''), 'q');
  const hand = (x, y) => P('M' + x + ' ' + y + 'v13l3.300-3 2.300 5 2.600-1.200-2.300-4.900h4.400z', 'n');
  const go = (x, y) => P('M' + x + ' ' + y + 'h10m-4-4 4 4-4 4', 'a');
  const page = (x, y, w, h) => P('M' + x + ' ' + y + 'h' + (w - 8) + 'l8 8v' + (h - 8) + 'h-' + w + 'z') + P('M' + (x + w - 8) + ' ' + y + 'v8h8', 'q');
  const pen = (x, y) => P('M' + x + ' ' + y + 'l2-6L' + (x + 15) + ' ' + (y - 19) + 'l4 4L' + (x + 6) + ' ' + (y - 2) + 'z');
  const pair = R(8, 7, 80, 38) + P('M52 7v38', 'q');
  const PIC = {
    write: lines(16, 13, [64, 52]) + lines(16, 34, [30]) + P('M52 28v12', 'a'),
    note: page(32, 6, 32, 40) + P('M48 20v14M41 27h14', 'a'),
    courses: R(14, 8, 26, 9, 'f') + lines(20, 24, [28, 24]) + R(14, 37, 26, 9, 'f') + P('M14 8v9M14 37v9', 'a') + lines(56, 24, [22, 16]),
    ask: R(14, 6, 68, 24, 'q', 8) + P('M26 30v8l9-8', 'q') + T(48, 24, '?', 't b'),
    beside: pair + lines(15, 17, [28, 22, 28]) + page(60, 13, 20, 26),
    recall: R(34, 5, 40, 27, 'q') + R(22, 15, 40, 30, 's') + T(42, 36, '?', 't b'),
    more: O(34, 26, 3.5, 'g') + O(48, 26, 3.5, 'g') + O(62, 26, 3.5, 'g'),
    slash: R(18, 6, 60, 40) + P('M26 16h6M26 27h6M26 38h6', 'a') + lines(40, 16, [28, 20, 24], 11) + R(20, 21.5, 56, 11, 'f', 2),
    select: R(16, 6, 56, 10, 'f') + R(16, 21, 56, 10, 'f') + lines(22, 11, [36, 44], 15) + lines(22, 42, [40]) + hand(70, 28),
    drag: P('M18 12h.1M18 18h.1M24 12h.1M24 18h.1', 'dots') + R(32, 8, 44, 13, 'f') + lines(38, 14.5, [30]) + lines(32, 32, [44, 34]) + P('M82 14v24m-4-4 4 4 4-4', 'a'),
    menu: lines(12, 14, [30, 24, 30]) + R(48, 6, 38, 40, 's') + P('M55 15h22M55 26h16M55 37h20') + hand(36, 26),
    copy: R(26, 6, 32, 28, 'q') + R(38, 17, 32, 28, 's') + lines(45, 27, [18, 13]),
    move: R(20, 19, 48, 14, 'f') + lines(27, 26, [32]) + P('M80 22V9m-4 4 4-4 4 4M80 30v13m-4-4 4 4 4-4', 'a'),
    link: T(28, 18, 'Theorem 3', 'w') + P('M8 22h41', 'a') + R(54, 28, 34, 17, 'f') + P('M54 28v17', 'a') + P('M50 18c14 0 20 2 21 8', 'q') + lines(61, 36.5, [20]),
    comment: lines(8, 13, [38, 32, 38, 26], 9) + P('M8 17h32', 'hl') + P('M56 9h32v22H70l-7 7v-7h-7z', 's') + lines(62, 17, [20, 14], 7),
    mark: lines(26, 13, [52, 44, 52], 13) + P('m12 13 2 2 4-5', 'a') + T(15, 31, '?') + T(15, 44, '★'),
    after: R(14, 6, 68, 40) + P('m22 17 2.500 2.500L30 14m-8 15.500 2.500 2.500L30 26.500', 'a') + O(26, 40, 2, 'q') + lines(38, 17, [34, 26, 32], 11.5),
    details: lines(14, 11, [60]) + R(14, 19, 26, 11, 'f', 5.5) + R(45, 19, 26, 11, 'f', 5.5) + lines(14, 40, [68]) + P('m24.500 23 2.500 3 2.500-3M55.500 23l2.500 3 2.500-3', 'a'),
    pen: page(20, 5, 36, 42) + P('M27 36c4-14 8 4 11-8s5 6 9 2', 'a') + pen(56, 36),
    addpage: R(18, 6, 26, 36) + lines(24, 15, [14, 10]) + R(52, 6, 26, 36, 'dash') + P('M65 18v12M59 24h12', 'a'),
    scrub: P('M22 34c4-16 8 4 12-9s6 7 10-1', 'q') + P('M16 38 24 16 30 38 38 16 44 38 52 20', 'a') + pen(54, 22),
    rub: P('M12 30c6-14 10 2 14-6M54 26c6-6 10 4 18-6', 'a') + O(40, 25, 11, 's'),
    pens: O(24, 26, 5, 'n') + O(46, 26, 8, 'g') + O(46, 26, 12, 'q') + O(70, 26, 4, 'n'),
    tap2: O(36, 24, 7, 'f') + O(56, 20, 7, 'f') + P('M30 42h30m-26-4-4 4 4 4', 'a'),
    snap: P('M12 40c4-10 9-18 14-28 6 9 9 18 15 27-9 2-20 0-29 1', 'q') + go(45, 26) + P('M74 12 88 40H60z', 'a'),
    circle: P('M22 30c4-14 8 4 11-8s5 6 9 2', 'q') + P('M32 10c16-2 22 8 18 18s-30 12-35 2 3-18 17-20z', 'a') + R(62, 14, 24, 15, 's') + P('M67 29v5l6-5', 'q'),
    typed: P('M10 34c4-18 8 4 12-10s6 8 10 0', 'q') + go(42, 26) + T(72, 32, 'Aa', 't b'),
    scratch: pair + lines(15, 17, [28, 22, 28]) + P('M59 34c4-16 7 2 11-8s6 4 11-2', 'a'),
    full: R(10, 6, 76, 40) + P('M30 20v-6h6M66 20v-6h-6M30 32v6h6M66 32v6h-6', 'a'),
    drop: page(35, 4, 26, 30) + T(48, 26, 'PDF') + P('M20 36v10h56V36', 'q') + P('M48 34v8m-4-4 4 4 4-4', 'a'),
    hl: lines(16, 13, [64, 50, 64], 13) + P('M16 26h44', 'hl') + hand(60, 28),
    quote: page(8, 7, 26, 38) + P('M13 24h14', 'hl') + go(41, 26) + lines(60, 18, [28]) + P('M60 25v14', 'a') + lines(66, 29, [20]) + T(76, 40, 'p. 12'),
    area: page(20, 5, 56, 42) + R(34, 17, 28, 20, 'dashf') + P('M39 32c5 0 5-10 9-10s4 10 9 10', 'a'),
    lost: lines(14, 13, [68]) + lines(14, 39, [54]) + P('M14 26h8', 'q') + O(34, 26, 8, 'f') + T(34, 30, '?') + lines(48, 26, [32]),
    tidy: P('M8 13c6-6 8 6 14 0s8 4 11-1M8 26c7 4 10-6 15-1M8 39c4-4 10 4 16-1', 'q') + go(42, 26) + P('M60 13h28M60 26h28M60 39h18', 'a'),
    visual: P('M14 6v38h70', 'q') + P('M18 43c16 0 16-32 31-32s15 32 31 32z', 'f') + P('M18 43c16 0 16-32 31-32s15 32 31 32', 'a'),
    key: O(32, 26, 9) + P('M41 26h34v8M65 26v6') + O(32, 26, 2.5, 'g'),
    pick: R(14, 7, 68, 16) + P('m20 15 2.500 2.500 4.500-5', 'a') + lines(36, 15, [36]) + R(14, 30, 68, 16) + lines(36, 38, [28]) + R(20, 34, 8, 8, 'q', 2),
    test: R(24, 7, 48, 26) + T(48, 26, '?', 't b') + P('m22 43 5 5m0-5-5 5', 'q') + P('m68 45 3 3 6-6', 'a') + P('M40 45h16', 'q'),
    all: R(10, 12, 22, 28, 'f') + R(37, 12, 22, 28, 'f') + R(64, 12, 22, 28, 'f') + lines(15, 22, [12, 8]) + lines(42, 22, [12, 8]) + lines(69, 22, [12, 8]),
    saved: R(20, 7, 56, 38) + P('M20 15h56', 'q') + P('m38 30 7 7 13-14', 'a'),
    drive: P('M30 38a10 10 0 0 1-1-20 15 15 0 0 1 29-2 11 11 0 0 1 8 22z') + P('M48 45V25m-5 5 5-5 5 5', 'a'),
    twodev: R(10, 9, 46, 28) + P('M4 43h58', 'q') + R(68, 13, 20, 32) + P('M30 23h18m-4-4 4 4-4 4', 'a'),
    file: page(33, 5, 30, 38) + T(48, 28, '.zip') + P('M20 47h56', 'q'),
    pdf: page(33, 5, 30, 40) + T(48, 31, 'PDF'), tex: page(33, 5, 30, 40) + T(48, 31, 'TeX'),
    clock: O(50, 26, 18) + P('M50 15v11l8 5', 'a'),
    lock: R(33, 23, 30, 22) + P('M39 23v-6a9 9 0 0 1 18 0v6') + P('M48 32v5', 'a'),
    home: R(33, 4, 30, 44, '', 5) + R(40, 12, 16, 16, 'f', 4) + P('M48 15v10M43 20h10', 'a'),
    find: O(42, 23, 12) + P('m51 32 11 11', 'a'), block: R(16, 6, 64, 13, 'q') + R(16, 29, 64, 15, 'f') + P('M48 32v9M43.500 36.500h9', 'a'),
    undo: P('M36 14 26 24l10 10', 'a') + P('M26 24h28a10 10 0 0 1 0 20h-8'), side: R(14, 7, 68, 38) + R(14, 7, 20, 38, 'f') + P('M34 7v38', 'a'),
    out: R(18, 13, 60, 26, 'dash') + lines(26, 22, [34, 24]), sym: T(26, 32, '∑', 't b') + T(49, 32, 'θ', 't b') + T(71, 32, '∞', 't b')
  };

  // ---- cards. k: keys (⌘ ⇧ ⌥ become Ctrl Shift Alt off a Mac) · w: what you type · at: where to click · p: a drawing · h: a small piece of the page · m: math · s: one sentence · f: more words to find it by
  const box = (kind, name) => '<span class="hb" style="--c:var(--k-' + kind + ');--b:var(--k-' + kind + '-soft)"><b>' + name + '</b><i></i></span>';
  const say = x => '<span class="hsay">' + x + '</span>';
  const TOPICS = [
    { id: 'start', name: 'Start', pic: 'write', cards: [
      { t: 'Write', p: 'write', s: 'Click the page. Then type.', f: 'begin text edit' },
      { t: 'New note', p: 'note', at: ['New note'], f: 'create lecture' },
      { t: 'New course', p: 'courses', at: ['New note ▾', 'Course'], s: 'Drag a note to move it.', f: 'folder organize rename sort' },
      { t: 'Ask', p: 'ask', k: ['⌘', 'J'], f: 'ai chat explain question claude' },
      { t: 'Read a PDF', p: 'beside', at: ['Reading'], f: 'slides book' },
      { t: 'Recall', p: 'recall', at: ['Recall'], f: 'study review exam' },
      { t: 'Find', p: 'find', k: ['⌘', 'F'], f: 'search replace' },
      { t: 'All other tools', p: 'more', at: ['⋯'], f: 'menu settings more' }] },
    { id: 'math', name: 'Math', pic: 'sym', cards: [
      { t: 'Start or end math', h: say('$ … $'), w: '$', f: 'formula equation inline latex dollar mk' },
      { t: 'Large equation', h: say('$$ … $$'), w: '$$', f: 'display numbered dm' },
      { t: 'All symbols', p: 'sym', k: ['⌘', ';'], f: 'palette greek letters' },
      { t: 'Next empty place', h: say('<i class="slot"></i><u></u><i class="slot on"></i>'), k: ['Tab'], f: 'jump step out placeholder' },
      { t: 'Fraction', m: '\\frac{a+b}{2}', w: '(a+b)/2', f: 'divide over' },
      { t: 'Subscript, power', m: 'x_i^2', w: 'x_i^2', f: 'index exponent superscript squared' },
      { t: 'Root', m: '\\sqrt{n}', w: 'sqrt(n)', f: 'square' },
      { t: 'Sum', m: '\\sum_{i=1}^{n} x_i', w: 'sum_(i=1)^n x_i', f: 'series sigma total' },
      { t: 'Integral', m: '\\int_0^1 x^2\\,dx', w: 'int_0^1 x^2 dx', f: 'integrate area' },
      { t: 'Limit', m: '\\lim_{n \\to \\infty} a_n', w: 'lim_(n -> oo) a_n', f: 'infinity arrow tends' },
      { t: 'Greek', m: '\\alpha,\\ \\theta', w: ';a  theta', f: 'letters alpha beta mu sigma' },
      { t: 'Hat and bar', m: '\\hat{\\theta},\\ \\bar{X}', w: 'hat(theta), bar(X)', f: 'mean estimator accent average' },
      { t: 'Distribution', m: 'X \\sim N(\\mu, \\sigma^2)', w: 'X ~ N(mu, sigma^2)', f: 'normal distributed as' },
      { t: 'Compare', m: 'x \\ge 0,\\ a \\ne b', w: 'x >= 0, a != b', f: 'less greater equal inequality not' },
      { t: 'Sets', m: 'x \\in \\mathbb{R}', w: 'x in RR', f: 'real numbers element union' },
      { t: 'Matrix', m: '\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}', w: 'pmat22', s: 'Then type a space.', f: 'vector array mat23 grid' },
      { t: 'Say it in words', m: '\\mathbb{E}[X \\mid Y]', w: 'expected value of X given Y', f: 'english natural language' },
      { t: 'Undo automatic math', h: say('<span>x<sub>1</sub></span><u>→</u>x_1'), k: ['⌫'], f: 'backspace auto stop words' }] },
    { id: 'blocks', name: 'Blocks', pic: 'block', cards: [
      { t: 'All blocks', p: 'slash', w: '/', f: 'insert menu type kinds' },
      { t: 'Definition', h: box('def', 'Definition 1'), w: 'def:' },
      { t: 'Theorem', h: box('thm', 'Theorem 1'), w: 'thm:', f: 'prop: lem: cor: proposition lemma corollary result' },
      { t: 'Proof', h: box('rmk', 'Proof'), w: 'pf:' },
      { t: 'Example', h: box('ex', 'Example 1'), w: 'ex:', f: 'exercise:' },
      { t: 'Remark', h: box('rmk', 'Remark'), w: 'rmk:', f: 'intu: motiv: intuition motivation' },
      { t: 'Warning', h: box('warn', 'Watch out'), w: 'warn:', f: 'fix: correction error' },
      { t: 'Question for teacher', h: '<span class="hb" style="--c:var(--ask);--b:var(--ask-soft)"><b>Question</b><i></i></span>', w: 'ask:' },
      { t: 'Heading', h: '<span class="hh">Heading</span>', w: '#', s: 'Use ## and ### for smaller headings.', f: 'title section outline h1 h2 h3' },
      { t: 'Table', h: '<span class="htab"><i></i><i></i><i></i><i></i><i></i><i></i></span>', w: '|', f: 'grid rows columns' },
      { t: 'Drawing', p: 'pen', w: 'draw:', f: 'sketch diagram shapes arrows ink' },
      { t: 'Code', h: '<code class="hcode"><b>def</b> f(x):</code>', w: '```python', f: 'program r' },
      { t: 'Line', h: '<span class="hrule"></span>', w: '---', f: 'divider separator' }] },
    { id: 'text', name: 'Text', pic: 'hl', cards: [
      { t: 'Bold', h: '<b class="big">bold</b>', k: ['⌘', 'B'], w: '*bold*', f: 'strong' },
      { t: 'Italic', h: '<em class="big">italic</em>', k: ['⌘', 'I'], w: '_italic_', f: 'emphasis' },
      { t: 'Underline', h: '<u class="big">line</u>', k: ['⌘', 'U'], w: '__line__' },
      { t: 'Highlight', h: '<mark class="big hlm">key idea</mark>', k: ['⌘', '⇧', 'H'], w: '==key idea==', f: 'colour color yellow green' },
      { t: 'List', h: '<span class="hli">one<br>two</span>', w: '- one', f: 'bullet numbered 1. checklist todo []' },
      { t: 'Superscript', h: '<span class="big">x<sup>2</sup></span>', k: ['⌘', '.'], f: 'power raise' },
      { t: 'Subscript', h: '<span class="big">x<sub>1</sub></span>', k: ['⌘', ','], f: 'lower index' },
      { t: 'Link to a theorem', p: 'link', w: 'Theorem 3', s: 'You can also type @.', f: 'reference cite equation eq def section §' },
      { t: 'Comment', p: 'comment', k: ['⌘', '⇧', 'M'], f: 'margin note reply' },
      { t: 'Mark a block', p: 'mark', k: ['⌘', '⇧', 'K'], f: 'to-do todo important check star exam ask error' },
      { t: 'Open details', p: 'details', s: 'Click a name.', f: 'proof example hidden fold show aside' }] },
    { id: 'move', name: 'Move', pic: 'move', cards: [
      { t: 'Move a block', p: 'drag', s: 'Drag the handle on the left.', f: 'reorder' },
      { t: 'Move with keys', p: 'move', k: ['⌥', '↑↓'], f: 'reorder up down' },
      { t: 'Select more blocks', p: 'select', k: ['⇧', 'click'], f: 'range several multiple' },
      { t: 'Select all', p: 'select', k: ['⌘', 'A'], s: 'In a block, do this two times.', f: 'everything' },
      { t: 'Copy a block', p: 'copy', k: ['⌘', 'C'], f: 'cut paste' },
      { t: 'Duplicate', p: 'copy', k: ['⌘', 'D'], f: 'repeat' },
      { t: 'Block menu', p: 'menu', s: 'Right-click a block.', f: 'turn into change type convert' },
      { t: 'New block below', p: 'block', k: ['⌘', '↵'], f: 'enter insert' }] },
    { id: 'pen', name: 'Pen', pic: 'pen', cards: [
      { t: 'Paper note', p: 'pen', at: ['New note ▾', 'Handwritten note'], f: 'handwriting stylus apple pencil ipad draw' },
      { t: 'Erase by scribbling', p: 'scrub', s: 'Go back and forth over it with the pen.', f: 'eraser rub out delete cross scratch' },
      { t: 'Change the eraser', p: 'rub', s: 'Click the eraser two times.', f: 'part stroke size highlighter only' },
      { t: 'Change a pen', p: 'pens', s: 'Click the pen in use again.', f: 'colour color thickness width saved three' },
      { t: 'Undo with two fingers', p: 'tap2', s: 'Tap the page.', f: 'touch ipad gesture' },
      { t: 'Neat shapes', p: 'snap', s: 'Draw it. Hold still at the end.', f: 'triangle arrow line circle box diamond straight' },
      { t: 'Ask about handwriting', p: 'circle', s: 'Circle it with the lasso. Click the bubble.', f: 'lasso claude comment question' },
      { t: 'Add a page', p: 'addpage', s: 'Point at a page number. Click ＋.', f: 'new page' },
      { t: 'Full screen', p: 'full', s: 'Click the corner arrows.', f: 'large ipad window' },
      { t: 'Change to typed notes', p: 'typed', s: 'Right-click the note. Your pages stay.', at: ['Convert to typed notes'], f: 'convert handwriting recognize ocr' },
      { t: 'Scratch paper', p: 'scratch', at: ['⋯', 'Scratch'], f: 'rough work beside' }] },
    { id: 'read', name: 'PDFs', pic: 'drop', cards: [
      { t: 'Add a PDF', p: 'drop', s: 'Drag the file to the page.', f: 'upload reading slides book' },
      { t: 'Read beside notes', p: 'beside', at: ['Reading'], f: 'side panel split' },
      { t: 'Highlight', p: 'hl', s: 'Select words. Click Highlight.', f: 'mark annotate' },
      { t: 'Quote in notes', p: 'quote', s: 'The page number goes back to the PDF.', f: 'cite copy page link' },
      { t: 'Use a figure', p: 'area', s: 'Drag a box around it.', f: 'picture formula screenshot crop ask' }] },
    { id: 'ask', name: 'Claude', pic: 'ask', cards: [
      { t: 'Ask about words', p: 'ask', k: ['⌘', 'J'], s: 'Select the words first.', f: 'explain ai question chat' },
      { t: 'Lost here', p: 'lost', s: 'Right-click the block. Read it again after class.', at: ['Lost here'], f: 'confused later' },
      { t: 'Clean up notes', p: 'tidy', at: ['⋯', 'Claude'], f: 'fix summarize outline write tidy' },
      { t: 'Make a visual', p: 'visual', at: ['⋯', 'Claude'], f: 'picture animation diagram plot graph' },
      { web: 1, t: 'Connect an AI', p: 'key', at: ['⋯', 'Settings'], s: 'The steps are there. All other tools work without it.', f: 'api key openai gpt harvard anthropic cost money' }] },
    { id: 'recall', name: 'Recall', pic: 'recall', cards: [
      { t: 'Make cards', p: 'pick', at: ['Recall'], s: 'Select the important ideas.', f: 'study sheet flashcards suggest' },
      { t: 'Use your words', p: 'write', s: 'Write one line on each card.', f: 'summary cue check my line' },
      { t: 'Test me', p: 'test', h2: '<kbd>Space</kbd> show <kbd>1</kbd> no <kbd>2</kbd> yes', f: 'quiz answers knew it not yet space' },
      { t: 'Full course', p: 'all', s: 'See the cards of all lectures.', f: 'exam print all of a course' },
      { t: 'After class', p: 'after', at: ['After class'], s: 'See your questions and marks.', f: 'todo lost review got it' }] },
    { id: 'save', name: 'Save', pic: 'saved', cards: [
      { t: 'Automatic', p: 'saved', s: 'Notes stay in this browser. Keep a copy.', f: 'save storage where are my notes lost missing' },
      { web: 1, t: 'Back up to Drive', p: 'drive', at: ['⋯', 'Settings'], s: 'Do this first.', f: 'google backup cloud blocked sign in pop-up' },
      { web: 1, t: 'Use a second device', p: 'twodev', at: ['⋯', 'Settings', 'Load from Drive'], f: 'ipad phone sync another computer' },
      { t: 'Save to a file', p: 'file', at: ['⋯', 'Settings'], f: 'backup zip restore export' },
      { t: 'PDF', p: 'pdf', at: ['⋯', 'Export'], f: 'print share send download' },
      { t: 'LaTeX', p: 'tex', at: ['⋯', 'Export'], f: 'overleaf homework hand in tex' },
      { t: 'Import LaTeX', p: 'tex', at: ['New note ▾', 'Import LaTeX'], f: 'open tex file problem set' },
      { t: 'Old versions', p: 'clock', at: ['⋯', 'Versions'], f: 'old version restore undo' },
      { t: 'Private', p: 'lock', s: 'There is no account. Ask sends your notes to your AI.', f: 'privacy account server security data' },
      { web: 1, t: 'Put it on an iPad', p: 'home', at: ['Share', 'Add to Home Screen'], f: 'app install phone' }] },
    { id: 'keys', name: 'Keys', pic: 'keys', cards: [
      { t: 'Undo', p: 'undo', k: ['⌘', 'Z'], f: 'back mistake' }, { t: 'Redo', p: 'redo', k: ['⌘', '⇧', 'Z'] },
      { t: 'Hide the note list', p: 'side', k: ['⌘', '\\'], f: 'sidebar show' }, { t: 'Close the block', p: 'out', k: ['Esc'], f: 'leave stop editing' },
      { t: 'Open Help', p: 'ask', k: ['?'], f: 'shortcuts' },
      ...['Ask', 'Find', 'New block below', 'All symbols', 'Bold', 'Italic', 'Underline', 'Highlight', 'Comment', 'Mark a block', 'Move with keys', 'Select all', 'Duplicate'].map(t => ({ same: t }))] }];
  PIC.redo = '<g transform="matrix(-1 0 0 1 96 0)">' + PIC.undo + '</g>';
  PIC.keys = R(14, 12, 30, 28, '', 6) + R(52, 12, 30, 28, 'f', 6) + T(29, 31, mac ? '⌘' : '⌃', 't b') + T(67, 31, 'J', 't b');
  let art = window.__art; try { art = art || window.parent.__art; } catch (e) {} // the claude.ai edition has no Drive and needs no key
  for (const x of TOPICS) { x.cards = x.cards.filter(c => !(c.web && art)); for (const c of x.cards) c.in = x; }
  const every = TOPICS.flatMap(x => x.cards).filter(c => !c.same), find1 = t => every.find(c => c.t === t);
  for (const x of TOPICS) x.cards = x.cards.map(c => c.same ? find1(c.same) : c);

  const math = t => { try { return window.katex.renderToString(t, { throwOnError: false, displayMode: true }); } catch (e) { return esc(t); } };
  const keys = k => '<span class="hk">' + k.map(x => '<kbd>' + esc(KEYS[x] || x) + '</kbd>').join('') + '</span>';
  const only = c => c.at && c.at.length === 1 && c.at[0] === c.t; // the button says it all
  function card(c) {
    const pic = c.m ? '<span class="hm">' + math(c.m) + '</span>' : c.h || svg(PIC[c.p]);
    return '<li class="hc' + (c.m ? ' ism' : '') + '"><div class="hp">' + pic + '</div>' + (only(c) ? '' : '<b class="ht">' + esc(c.t) + '</b>') +
      (c.k ? keys(c.k) : '') + (c.w ? '<code class="hw">' + esc(c.w) + '</code>' : '') + (c.at ? '<span class="hat">' + c.at.map(a => '<span>' + esc(a) + '</span>').join('<i>›</i>') + '</span>' : '') +
      (c.h2 ? '<span class="hk">' + c.h2 + '</span>' : '') + (c.s ? '<span class="hs">' + esc(c.s) + '</span>' : '') + '</li>';
  }
  // every word you type must start a word of the card (its name counts most, then its keys and typing, then the hidden words)
  function search(q) {
    const norm = s => s.toLowerCase(), qs = norm(q).trim().split(/\s+/).filter(Boolean), out = [];
    for (const c of every) {
      const name = norm(c.t), typed = norm([c.w || '', (c.at || []).join(' ')].join(' ')), rest = norm([c.f || '', c.s || '', c.in.name].join(' '));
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
    el.innerHTML = '<div class="hbar"><input type="search" class="hq" placeholder="Search help" aria-label="Search help" spellcheck="false" autocomplete="off">' +
      (o.starter ? '<button class="hstart">Try it</button>' : '') + (o.guide && !window.__art ? '<a class="hbig" href="guide.html" target="_blank" rel="noopener" title="Open the full page" aria-label="Open the full page"><svg viewBox="0 0 16 16"><path d="M9.500 2.500h4v4M13.500 2.500 9 7M6.500 13.500h-4v-4M2.500 13.500 7 9"/></svg></a>' : '') +
      (o.close ? '<button class="hx" aria-label="Close" title="Close (Esc)">✕</button>' : '') + '</div>' +
      '<div class="htabs" role="tablist" aria-label="Topics">' + TOPICS.map(x => '<button role="tab" data-h="' + x.id + '">' + svg(PIC[x.pic]) + '<span>' + x.name + '</span></button>').join('') + '</div><ul class="hcards" tabindex="-1"></ul>';
    const list = el.querySelector('.hcards'), inp = el.querySelector('.hq'), tabs = [...el.querySelectorAll('[data-h]')];
    const paint = () => {
      const L = q.trim() ? search(q) : TOPICS.find(x => x.id === last).cards;
      list.innerHTML = L.length ? L.map(card).join('') : '<li class="hnone">' + svg(PIC.find) + 'No result. Use a different word.</li>'; list.scrollTop = 0; list.classList.toggle('many', L.length > 12); list.classList.toggle('konly', !q.trim() && last === 'keys');
      for (const b of tabs) { const on = !q.trim() && b.dataset.h === last; b.setAttribute('aria-selected', on); b.tabIndex = on || (q.trim() && b === tabs[0]) ? 0 : -1; }
    };
    const pick = id => { last = id; q = inp.value = ''; paint(); if (o.hash) { try { history.replaceState(null, '', '#' + id); } catch (e) {} } };
    tabs.forEach((b, i) => { b.onclick = () => pick(b.dataset.h);
      b.onkeydown = e => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = tabs[(i + d + tabs.length) % tabs.length]; pick(n.dataset.h); n.focus(); }; });
    inp.oninput = () => { q = inp.value; paint(); };
    inp.onkeydown = e => { if (e.key === 'Escape' && inp.value) { e.stopPropagation(); e.preventDefault(); q = inp.value = ''; paint(); } };
    if (o.close) el.querySelector('.hx').onclick = o.close;
    if (o.starter) el.querySelector('.hstart').onclick = o.starter;
    if (o.topic && TOPICS.some(x => x.id === o.topic)) last = o.topic;
    paint();
    return { pick, focus: () => inp.focus({ preventScroll: true }) };
  }
  return { mount, search, TOPICS };
})();
