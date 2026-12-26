/* tldraw as the notebook uses it: one editor on each page in view, without tldraw's own bars. Built into vendor/tldraw/tldraw.js; js/tlpage.js is its only user.
   It knows nothing of notes: items come in as plain strokes and boxes, and what the pen or the hand changed goes back out the same way. */
import { createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { TldrawEditor, createTLStore, ShapeUtil, DrawShapeUtil, HighlightShapeUtil, DrawShapeTool, HighlightShapeTool, SelectTool, defaultOverlayUtils, registerDefaultSideEffects,
  Rectangle2d, Polyline2d, Vec, T, b64Vecs, getIndices, getIndexAbove, resizeBox, useValue, SVGContainer } from 'tldraw';
import 'tldraw/tldraw.css';

const host = new WeakMap(); // editor → what the page gave to mount()
const rnd = v => Math.round(v * 100) / 100;

// ink keeps the exact colour and width of the notebook's pens; lines from before tldraw keep their exact shape
const inkValues = (hl) => ({ getCustomDisplayValues(editor, shape) { const m = shape.meta; if (!m.c) return {};
  return hl ? { strokeColor: m.c, strokeWidth: Math.max(1, m.w - 1), underlayOpacity: 0.5, overlayOpacity: 0.12 } : { strokeColor: m.c, strokeWidth: m.w * 1.15 - 1 }; } });
class Draw extends DrawShapeUtil.configure(inkValues()) {
  component(shape) { const d = shape.meta.d; return d ? h(SVGContainer, null, h('path', { d, fill: shape.meta.c, transform: 'scale(' + shape.props.scaleX + ' ' + shape.props.scaleY + ')' })) : super.component(shape); }
}
const Highlight = HighlightShapeUtil.configure(inkValues(true));

// the notebook's own boxes, arrows, tables, text with math and pictures: tldraw moves and resizes them, the notebook draws them
class Box extends ShapeUtil {
  static type = 'nb';
  static props = { w: T.number, h: T.number, line: T.boolean, solid: T.boolean, s: T.any };
  getDefaultProps() { return { w: 10, h: 10, line: false, solid: true, s: {} }; }
  live(shape) { const { s, w, h: H, line } = shape.props; return line ? s : { ...s, x: shape.x, y: shape.y, w, h: H }; }
  getGeometry(shape) {
    const { w, h: H, line, solid, s } = shape.props;
    if (line) return new Polyline2d({ points: host.get(this.editor).linePoints(s, this.map(shape)).map(p => new Vec(p[0], p[1])) });
    return new Rectangle2d({ width: Math.max(1, w), height: Math.max(1, H), isFilled: solid });
  }
  map(shape) { const m = { [shape.props.s.id]: this.live(shape) }; if (shape.props.line) for (const id of [shape.props.s.a1, shape.props.s.a2]) { const r = id && this.editor.getShape('shape:' + id); if (r) m[id] = this.live(r); } return m; }
  component(shape) {
    const html = useValue('look', () => { const s = this.live(shape); return host.get(this.editor).look(s, this.map(shape)); }, [shape]);
    return h(SVGContainer, null, h('g', { transform: shape.props.line ? undefined : 'translate(' + -shape.x + ' ' + -shape.y + ')', dangerouslySetInnerHTML: { __html: html } }));
  }
  getIndicatorPath(shape) { const p = new Path2D(); if (!shape.props.line) p.rect(0, 0, shape.props.w, shape.props.h); return p; }
  canBind() { return false; }
  canRotate() { return false; }
  hideRotateHandle() { return true; }
  hideResizeHandles(shape) { return shape.props.line; }
  hideSelectionBoundsFg(shape) { return shape.props.line; }
  canEdit() { return false; }
  isAspectRatioLocked(shape) { return shape.props.s.t === 'img'; }
  onResize(shape, info) { return shape.props.line ? undefined : resizeBox(shape, info, { minWidth: 12, minHeight: 12 }); }
}

const utils = [Draw, Highlight, Box], tools = [DrawShapeTool, HighlightShapeTool, SelectTool];
const none = { Background: null, LoadingScreen: null, Spinner: null, InFrontOfTheCanvas: null };

/* mount(el, o): o = { key, pen() → {c, w}, look(s, map) → svg, linePoints(s, map), oldPath(item) → svg path, onChange({added, changed, removed}), onSelect(ids), onReady() } */
function mount(el, o) {
  const store = createTLStore({ shapeUtils: utils, bindingUtils: [] }), root = createRoot(el), rev = new Map(); let editor = null, order = '', was = '', dirty = new Set(), raf = 0, off = [], dead = false;
  const api = {
    get editor() { return editor; },
    // the page is k screen pixels per unit
    zoom(k) { if (!editor) return; editor.updateViewportScreenBounds(editor.getContainer()); const c = editor.getCamera(); if (Math.abs(c.z - k) > 1e-6 || c.x || c.y) editor.setCamera({ x: 0, y: 0, z: k }, { immediate: true, force: true }); },
    tool(t) { if (editor && editor.getCurrentToolId() !== t) editor.setCurrentTool(t); },
    busy: () => !!editor && (editor.inputs.getIsPointing() || !/idle$/.test(editor.getPath())),
    // the page as it is now: [{ id, rev, … }] from back to front. Only what is new, changed or gone is touched
    sync(items, make, sel) {
      if (!editor || dead) return; const on = new Set(), puts = [], fresh = [];
      for (const it of items) { on.add(it.id); if (rev.get(it.id) !== it.rev) { fresh.push(it); rev.set(it.id, it.rev); } }
      const gone = []; for (const id of rev.keys()) if (!on.has(id)) { gone.push(id); rev.delete(id); }
      const now = items.map(it => it.id).join(), pid = editor.getCurrentPageId(); let idx = null;
      if (now !== order) { const old = order; order = now; if (!(old && now.startsWith(old) && now[old.length] === ',')) { const l = getIndices(items.length); idx = new Map(items.map((it, i) => [it.id, l[i]])); } }
      let top = idx ? null : editor.getSortedChildIdsForParent(pid).reduce((a, id) => { const x = editor.getShape(id).index; return !a || x > a ? x : a; }, null);
      const nw = new Set(fresh); for (const it of fresh) { const had = store.get(it.id), index = idx ? idx.get(it.id) : had ? had.index : (top = getIndexAbove(top)); puts.push(record(it, make(it), pid, index)); }
      if (idx) for (const it of items) if (!nw.has(it)) { const r = store.get(it.id); if (r && r.index !== idx.get(it.id)) puts.push({ ...r, index: idx.get(it.id) }); }
      if (puts.length || gone.length) store.mergeRemoteChanges(() => { if (gone.length) store.remove(gone.filter(id => store.has(id))); if (puts.length) store.put(puts); });
      api.select(sel);
    },
    // a change made here is now also in the page's own data
    adopt(id, r) { rev.set(id, r); order = order ? order.split(',').includes(id) ? order : order + ',' + id : id; },
    drop(id) { rev.delete(id); order = order.split(',').filter(x => x !== id).join(); if (store.has(id)) store.mergeRemoteChanges(() => store.remove([id])); },
    select(ids) { if (!editor) return; const a = editor.getSelectedShapeIds(); if (a.join() !== was) { was = a.join(); if (a.length) { o.onSelect(a); return; } } // (just picked by hand: that goes first)
      if (a.length !== ids.length || a.some((x, i) => ids.indexOf(x) < 0)) store.mergeRemoteChanges(() => { editor.setSelectedShapes(ids.filter(id => store.has(id))); was = editor.getSelectedShapeIds().join(); }); },
    // the page passes on a press; moves reach tldraw by themselves
    press(type, e) { const cv = el.querySelector('.tl-canvas'); if (!cv) return; if (!cv._own) { cv._own = true; cv.setPointerCapture = cv.releasePointerCapture = () => {}; } /* (the page holds the pointer) */ if (type === 'pointerdown') { editor.updateViewportScreenBounds(editor.getContainer()); if (!editor.getInstanceState().isFocused) editor.updateInstanceState({ isFocused: true }); }
      cv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: e.pointerId, pointerType: e.pointerType, isPrimary: e.isPrimary, button: type === 'pointercancel' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0, pressure: e.pressure, clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey, altKey: e.altKey, ctrlKey: e.ctrlKey, metaKey: e.metaKey }));
      if (type !== 'pointerdown') tell(); },
    // the points of the stroke being drawn, in page units; stop(): it goes
    drawing() { const id = [...dirty].find(i => !rev.has(i)), s = id && editor.getShape(id); return s ? points(s) : null; },
    stop() { if (!editor) return; const ids = [...dirty].filter(i => !rev.has(i)); editor.cancel(); dirty.clear(); store.mergeRemoteChanges(() => store.remove(ids.filter(i => store.has(i)))); },
    destroy() { dead = true; cancelAnimationFrame(raf); off.forEach(f => f()); root.unmount(); }
  };
  const record = (it, d, pid, index) => {
    const r = { id: it.id, typeName: 'shape', parentId: pid, index, rotation: 0, isLocked: false, opacity: 1 };
    if (d.s) return { ...r, type: 'nb', x: d.line ? 0 : d.x, y: d.line ? 0 : d.y, meta: {}, props: { w: d.w, h: d.h, line: d.line, solid: d.solid, s: d.s } };
    const p = d.p, x = p[0], y = p[1], pts = []; for (let i = 0; i < p.length; i += 3) pts.push({ x: rnd(p[i] - x), y: rnd(p[i + 1] - y), z: p[i + 2] / 100 });
    const props = { color: 'black', size: 's', segments: [{ type: 'free', path: b64Vecs.encodePoints(pts) }], isComplete: true, isPen: d.pen, scale: 1, scaleX: 1, scaleY: 1 }, meta = { c: d.c, w: d.w }; if (d.d) meta.d = d.d(x, y);
    return { ...r, type: d.hl ? 'highlight' : 'draw', x, y, meta, props: d.hl ? props : { ...props, fill: 'none', dash: 'draw', isClosed: false } };
  };
  const points = (s) => { const m = editor.getShapePageTransform(s.id), out = [], { scaleX, scaleY } = s.props; for (const g of s.props.segments) for (const v of b64Vecs.decodePoints(g.path, g.dim)) { const q = m.applyToPoint({ x: v.x * scaleX, y: v.y * scaleY }); out.push(q.x, q.y, Math.round((v.z == null ? 0.5 : v.z) * 100)); } return out; };
  const plain = (s) => s.type === 'nb' ? { id: s.id, box: true, x: s.x, y: s.y, w: s.props.w, h: s.props.h, line: s.props.line } : { id: s.id, hl: s.type === 'highlight', pen: s.props.isPen, c: s.meta.c, w: s.meta.w, p: points(s) };
  // what the hand did, once it is done
  const tell = () => {
    if (dead || !dirty.size) return; if (api.busy()) { cancelAnimationFrame(raf); raf = requestAnimationFrame(tell); return; }
    const ids = [...dirty], ch = { added: [], changed: [], removed: [] }; dirty = new Set();
    for (const id of ids) { const s = store.get(id), known = rev.has(id); if (!s) { if (known) ch.removed.push(id); } else ch[known ? 'changed' : 'added'].push(plain(s)); }
    if (ch.added.length + ch.changed.length + ch.removed.length) o.onChange(ch);
  };
  for (const t of ['pointerdown', 'pointerup', 'pointercancel', 'contextmenu', 'click']) el.addEventListener(t, e => e.stopPropagation()); // (a press passed on by the page does not go back to it)
  root.render(h(TldrawEditor, { store, licenseKey: o.key, colorScheme: 'light', autoFocus: false, initialState: 'select', shapeUtils: utils, bindingUtils: [], assetUtils: [], tools, overlayUtils: defaultOverlayUtils, components: none,
    options: { maxShapesPerPage: 20000, maxPages: 1, createTextOnCanvasDoubleClick: false, spacebarPanning: false, rightClickPanning: false, edgeScrollSpeed: 0 }, cameraOptions: { isLocked: true, wheelBehavior: 'none' },
    onMount(e) {
      editor = e; host.set(e, o); e.getInitialMetaForShape = () => ({ ...o.pen() }); off.push(registerDefaultSideEffects(e));
      const saw = (r, from) => { if (from !== 'user') return; dirty.add(r.id); cancelAnimationFrame(raf); raf = requestAnimationFrame(tell); }, S = e.sideEffects;
      off.push(S.registerAfterCreateHandler('shape', saw), S.registerAfterChangeHandler('shape', (a, b, from) => saw(b, from)), S.registerAfterDeleteHandler('shape', saw));
      off.push(store.listen(() => { const l = e.getSelectedShapeIds(), k = l.join(); if (k !== was) { was = k; o.onSelect(l); } }, { source: 'user', scope: 'session' }));
      e.updateInstanceState({ isFocused: true }); o.onReady();
    } }));
  return api;
}
window.NBTldraw = { mount };
