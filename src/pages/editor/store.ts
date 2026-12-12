import { create } from 'zustand';
import { clonePixels, Pixels, resizeNearest } from '../../lib/textures';

export { resizeNearest };

export type Tool = 'pencil' | 'eraser' | 'fill' | 'picker' | 'line' | 'rect' | 'shade' | 'replace' | 'select';
export type RGBA = [number, number, number, number];

export interface Layer { id: string; name: string; pixels: Pixels; visible: boolean }

export interface Sel { x: number; y: number; w: number; h: number }
export interface Floating { buf: Pixels; x: number; y: number; snap: boolean }

interface EditorState {
  tool: Tool;
  primary: RGBA;
  secondary: RGBA;
  size: number;
  mirror: boolean;
  grid: boolean;
  fillShapes: boolean;
  zoom: number;
  recent: string[];
  replaceFrom: RGBA | null;
  replaceTol: number;
  replaceKeepShade: boolean;

  path: string | null;
  key: string | null;
  pixels: Pixels | null;
  original: Pixels | null;
  rev: number;
  undoStack: Uint8ClampedArray[];
  redoStack: Uint8ClampedArray[];

  layers: Layer[];
  activeLayerId: string | null;
  moveActive: boolean;
  selection: Sel | null;
  floating: Floating | null;
  clipboard: Pixels | null;
  onCommit: (() => void) | null;
  histories: Record<string, { undo: Uint8ClampedArray[]; redo: Uint8ClampedArray[] }>;

  set(p: Partial<EditorState>): void;
  open(path: string, pixels: Pixels, original: Pixels | null, key?: string): void;
  close(): void;
  dropHistories(paths: string[]): void;
  snapshot(): void;
  touch(): void;
  undo(): boolean;
  redo(): boolean;
  replace(p: Pixels): void;
  pushRecent(hex: string): void;
  applyReplace(to: RGBA): number;
  addLayer(name: string, pixels: Pixels): boolean;
  removeLayer(id: string): void;
  moveLayer(id: string, dir: 'up' | 'down'): void;
  setActiveLayer(id: string): void;
  toggleLayerVisible(id: string): void;
  upscaleAll(factor: number): void;
  setSelection(sel: Sel | null): void;
  selectAll(): void;
  clearSelection(): void;
  liftSelection(copy: boolean): void;
  moveFloating(x: number, y: number): void;
  commitFloating(): boolean;
  copySelection(): boolean;
  cutSelection(): boolean;
  pasteClipboard(): boolean;
}

const MAX_HISTORY = 100;
const MAX_HISTORIES = 30;
export const MAX_BRUSH_SIZE = 32;
export const MIN_ZOOM = 0.25;
export const MAX_LAYER_DIM = 2048;

export const useEditor = create<EditorState>((set, get) => ({
  tool: 'pencil',
  primary: [95, 208, 104, 255],
  secondary: [0, 0, 0, 0],
  size: 1,
  mirror: false,
  grid: true,
  fillShapes: false,
  zoom: 24,
  recent: [],
  replaceFrom: null,
  replaceTol: 12,
  replaceKeepShade: true,

  path: null,
  key: null,
  pixels: null,
  original: null,
  rev: 0,
  undoStack: [],
  redoStack: [],
  layers: [],
  activeLayerId: null,
  moveActive: false,
  selection: null,
  floating: null,
  clipboard: null,
  onCommit: null,
  histories: {},

  set: (p) => {
    if (get().floating && ((p.tool !== undefined && p.tool !== 'select') || p.moveActive)) get().commitFloating();
    if (p.tool !== undefined && p.tool !== 'select') set({ selection: null });
    set(p);
  },
  open: (path, pixels, original, key = path) => {
    const cur = get();
    const histories = { ...cur.histories };
    const curKey = cur.key ?? cur.path;
    if (curKey && cur.pixels && cur.layers.length < 2 && (cur.undoStack.length || cur.redoStack.length)) {
      delete histories[curKey];
      histories[curKey] = { undo: cur.undoStack, redo: cur.redoStack };
      const keys = Object.keys(histories);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_HISTORIES))) delete histories[k];
    }
    const saved = histories[key];
    const ok = saved && saved.undo.concat(saved.redo).every((d) => d.length === pixels.data.length);
    delete histories[key];
    set({
      path, key, pixels, original, histories,
      undoStack: ok ? saved.undo : [], redoStack: ok ? saved.redo : [],
      layers: [], activeLayerId: null, moveActive: false, selection: null, floating: null, rev: cur.rev + 1,
    });
  },
  close: () => set({ histories: {}, path: null, key: null, pixels: null, original: null, undoStack: [], redoStack: [], layers: [], activeLayerId: null, moveActive: false, selection: null, floating: null }),

  dropHistories(paths) {
    const all = paths.includes('*');
    const hit = (key: string) => all || paths.some((p) => key === p || key.startsWith(`${p}#`));
    const histories = Object.fromEntries(Object.entries(get().histories).filter(([key]) => !hit(key)));
    const cur = get().key ?? get().path;
    set(cur && hit(cur) ? { histories, undoStack: [], redoStack: [] } : { histories });
  },

  snapshot() {
    const { pixels, undoStack } = get();
    if (!pixels) return;
    set({ undoStack: [...undoStack.slice(-MAX_HISTORY + 1), new Uint8ClampedArray(pixels.data)], redoStack: [] });
  },
  touch: () => set({ rev: get().rev + 1 }),

  undo() {
    const fl = get().floating;
    if (fl) {
      set({ floating: null, selection: null });
      if (!fl.snap) { get().touch(); return true; }
    }
    const { pixels, undoStack, redoStack } = get();
    if (!pixels || !undoStack.length) return false;
    const prev = undoStack[undoStack.length - 1];
    if (prev.length !== pixels.data.length) return false;
    set({ redoStack: [...redoStack, new Uint8ClampedArray(pixels.data)], undoStack: undoStack.slice(0, -1) });
    pixels.data.set(prev);
    get().touch();
    return true;
  },
  redo() {
    if (get().floating) set({ floating: null, selection: null });
    const { pixels, undoStack, redoStack } = get();
    if (!pixels || !redoStack.length) return false;
    const next = redoStack[redoStack.length - 1];
    if (next.length !== pixels.data.length) return false;
    set({ undoStack: [...undoStack, new Uint8ClampedArray(pixels.data)], redoStack: redoStack.slice(0, -1) });
    pixels.data.set(next);
    get().touch();
    return true;
  },
  replace(p) {
    get().clearSelection();
    const cur = get().pixels;
    if (cur && cur.w === p.w && cur.h === p.h) { get().snapshot(); cur.data.set(p.data); get().touch(); return; }
    const next = clonePixels(p);
    const { layers, activeLayerId } = get();
    const nextLayers = layers.length ? layers.map((l) => (l.id === activeLayerId ? { ...l, pixels: next } : l)) : layers;
    set({ pixels: next, layers: nextLayers, undoStack: [], redoStack: [], rev: get().rev + 1 });
  },
  pushRecent(hex) {
    const r = get().recent.filter((c) => c !== hex);
    set({ recent: [hex, ...r].slice(0, 12) });
  },
  applyReplace(to) {
    const { pixels, replaceFrom, replaceTol, replaceKeepShade } = get();
    if (!pixels || !replaceFrom) return 0;
    const hits = matchColor(pixels, replaceFrom, replaceTol);
    if (!hits.length) return 0;
    get().snapshot();
    replacePixels(pixels, hits, replaceFrom, to, replaceKeepShade);
    get().touch();
    return hits.length;
  },

  addLayer(name, imgPixels) {
    get().clearSelection();
    const st = get();
    if (!st.pixels || !st.path) return false;
    const base: Layer[] = st.layers.length ? st.layers : [{ id: 'base', name: 'base', pixels: st.pixels, visible: true }];
    const curW = base[0].pixels.w, curH = base[0].pixels.h;
    const scale = Math.max(1, imgPixels.w / curW, imgPixels.h / curH);
    let targetW = Math.round(curW * scale);
    let targetH = Math.round(curH * scale);
    const clamped = targetW > MAX_LAYER_DIM || targetH > MAX_LAYER_DIM;
    if (clamped) {
      const down = MAX_LAYER_DIM / Math.max(targetW, targetH);
      targetW = Math.max(curW, Math.round(targetW * down));
      targetH = Math.max(curH, Math.round(targetH * down));
    }
    const resized = base.map((l) => (l.pixels.w === targetW && l.pixels.h === targetH ? l : { ...l, pixels: resizeNearest(l.pixels, targetW, targetH) }));
    const newPixels = imgPixels.w === targetW && imgPixels.h === targetH ? clonePixels(imgPixels) : resizeNearest(imgPixels, targetW, targetH);
    const id = `layer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const nextLayers = [...resized, { id, name, pixels: newPixels, visible: true }];
    set({ layers: nextLayers, activeLayerId: id, pixels: newPixels, undoStack: [], redoStack: [], rev: get().rev + 1 });
    return clamped;
  },
  removeLayer(id) {
    get().clearSelection();
    const { layers, activeLayerId } = get();
    if (layers.length < 2) return;
    const i = layers.findIndex((l) => l.id === id);
    if (i === -1) return;
    const nextLayers = layers.filter((l) => l.id !== id);
    const activeLayer = activeLayerId === id ? nextLayers[Math.max(0, i - 1)] : nextLayers.find((l) => l.id === activeLayerId)!;
    set({ layers: nextLayers, activeLayerId: activeLayer.id, pixels: activeLayer.pixels, undoStack: [], redoStack: [], rev: get().rev + 1 });
  },
  moveLayer(id, dir) {
    const layers = [...get().layers];
    const i = layers.findIndex((l) => l.id === id);
    const j = dir === 'up' ? i + 1 : i - 1;
    if (i === -1 || j < 0 || j >= layers.length) return;
    [layers[i], layers[j]] = [layers[j], layers[i]];
    set({ layers });
    get().touch();
  },
  setActiveLayer(id) {
    get().clearSelection();
    const layer = get().layers.find((l) => l.id === id);
    if (!layer) return;
    set({ activeLayerId: id, pixels: layer.pixels, undoStack: [], redoStack: [] });
  },
  toggleLayerVisible(id) {
    set({ layers: get().layers.map((l) => (l.id === id ? { ...l, visible: !l.visible } : l)) });
    get().touch();
  },
  upscaleAll(factor) {
    get().clearSelection();
    const { pixels, layers, activeLayerId } = get();
    if (!pixels) return;
    if (!layers.length) { set({ pixels: upscale(pixels, factor), undoStack: [], redoStack: [], rev: get().rev + 1 }); return; }
    const nextLayers = layers.map((l) => ({ ...l, pixels: upscale(l.pixels, factor) }));
    const active = nextLayers.find((l) => l.id === activeLayerId) ?? nextLayers[nextLayers.length - 1];
    set({ layers: nextLayers, activeLayerId: active.id, pixels: active.pixels, undoStack: [], redoStack: [], rev: get().rev + 1 });
  },

  setSelection: (selection) => set({ selection }),
  selectAll() {
    const p = get().pixels;
    if (!p) return;
    get().commitFloating();
    set({ tool: 'select', moveActive: false, selection: { x: 0, y: 0, w: p.w, h: p.h } });
  },
  clearSelection() {
    get().commitFloating();
    if (get().selection) set({ selection: null });
  },
  liftSelection(copy) {
    const { pixels, selection, floating } = get();
    if (!pixels || !selection || floating) return;
    get().snapshot();
    const buf = extractRegion(pixels, selection);
    if (!copy) clearRegion(pixels, selection);
    set({ floating: { buf, x: selection.x, y: selection.y, snap: true } });
    get().touch();
  },
  moveFloating(x, y) {
    const fl = get().floating;
    if (!fl || (fl.x === x && fl.y === y)) return;
    set({ floating: { ...fl, x, y }, selection: { x, y, w: fl.buf.w, h: fl.buf.h } });
  },
  commitFloating() {
    const { floating, pixels } = get();
    if (!floating) return false;
    if (!pixels) { set({ floating: null }); return false; }
    if (!floating.snap) get().snapshot();
    const { buf } = floating;
    for (let y = 0; y < buf.h; y++) {
      for (let x = 0; x < buf.w; x++) {
        const i = (y * buf.w + x) * 4;
        if (buf.data[i + 3] === 0) continue;
        const dx = floating.x + x, dy = floating.y + y;
        if (!inside(pixels, dx, dy)) continue;
        blendPx(pixels, dx, dy, [buf.data[i], buf.data[i + 1], buf.data[i + 2], buf.data[i + 3]]);
      }
    }
    set({ floating: null, selection: { x: floating.x, y: floating.y, w: buf.w, h: buf.h } });
    get().touch();
    get().onCommit?.();
    return true;
  },
  copySelection() {
    const { pixels, selection, floating } = get();
    if (floating) { set({ clipboard: clonePixels(floating.buf) }); return true; }
    if (!pixels || !selection) return false;
    set({ clipboard: extractRegion(pixels, selection) });
    return true;
  },
  cutSelection() {
    const { pixels, selection, floating } = get();
    if (!get().copySelection()) return false;
    if (floating) { set({ floating: null, selection: null }); get().touch(); return true; }
    if (!pixels || !selection) return false;
    get().snapshot();
    clearRegion(pixels, selection);
    set({ selection: null });
    get().touch();
    return true;
  },
  pasteClipboard() {
    const { clipboard, pixels } = get();
    if (!clipboard || !pixels) return false;
    get().commitFloating();
    set({ tool: 'select', moveActive: false, floating: { buf: clonePixels(clipboard), x: 0, y: 0, snap: false }, selection: { x: 0, y: 0, w: clipboard.w, h: clipboard.h } });
    get().touch();
    return true;
  },
}));

export function extractRegion(p: Pixels, r: Sel): Pixels {
  const out: Pixels = { w: r.w, h: r.h, data: new Uint8ClampedArray(r.w * r.h * 4) };
  for (let y = 0; y < r.h; y++) {
    for (let x = 0; x < r.w; x++) {
      const sx = r.x + x, sy = r.y + y;
      if (sx < 0 || sy < 0 || sx >= p.w || sy >= p.h) continue;
      const s = (sy * p.w + sx) * 4, d = (y * r.w + x) * 4;
      out.data[d] = p.data[s]; out.data[d + 1] = p.data[s + 1]; out.data[d + 2] = p.data[s + 2]; out.data[d + 3] = p.data[s + 3];
    }
  }
  return out;
}

export function clearRegion(p: Pixels, r: Sel) {
  for (let y = Math.max(0, r.y); y < Math.min(p.h, r.y + r.h); y++) {
    for (let x = Math.max(0, r.x); x < Math.min(p.w, r.x + r.w); x++) {
      const i = (y * p.w + x) * 4;
      p.data[i] = 0; p.data[i + 1] = 0; p.data[i + 2] = 0; p.data[i + 3] = 0;
    }
  }
}

export function idx(p: Pixels, x: number, y: number) { return (y * p.w + x) * 4; }
export function inside(p: Pixels, x: number, y: number) { return x >= 0 && y >= 0 && x < p.w && y < p.h; }

export function setPx(p: Pixels, x: number, y: number, c: RGBA) {
  if (!inside(p, x, y)) return;
  const i = idx(p, x, y);
  p.data[i] = c[0]; p.data[i + 1] = c[1]; p.data[i + 2] = c[2]; p.data[i + 3] = c[3];
}
export function blendPx(p: Pixels, x: number, y: number, c: RGBA) {
  if (!inside(p, x, y)) return;
  if (c[3] >= 255 || c[3] === 0) { setPx(p, x, y, c); return; }
  const i = idx(p, x, y);
  const sa = c[3] / 255;
  const da = p.data[i + 3] / 255;
  const oa = sa + da * (1 - sa);
  for (let k = 0; k < 3; k++) p.data[i + k] = (c[k] * sa + p.data[i + k] * da * (1 - sa)) / oa;
  p.data[i + 3] = oa * 255;
}
export function getPx(p: Pixels, x: number, y: number): RGBA {
  const i = idx(p, x, y);
  return [p.data[i], p.data[i + 1], p.data[i + 2], p.data[i + 3]];
}

export function linePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const pts: [number, number][] = [];
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    pts.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return pts;
}

export function rectPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): [number, number][] {
  const pts: [number, number][] = [];
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++)
    if (filled || x === ax || x === bx || y === ay || y === by) pts.push([x, y]);
  return pts;
}

export function brush(x: number, y: number, size: number): [number, number][] {
  const out: [number, number][] = [];
  const o = Math.floor((size - 1) / 2);
  for (let dy = 0; dy < size; dy++) for (let dx = 0; dx < size; dx++) out.push([x - o + dx, y - o + dy]);
  return out;
}

export function floodFill(p: Pixels, x: number, y: number, c: RGBA) {
  if (!inside(p, x, y)) return;
  const target = getPx(p, x, y);
  if (target.every((v, i) => v === c[i])) return;
  const same = (i: number) => p.data[i] === target[0] && p.data[i + 1] === target[1] && p.data[i + 2] === target[2] && p.data[i + 3] === target[3];
  const seen = new Uint8Array(p.w * p.h);
  const stack: [number, number][] = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (!inside(p, cx, cy) || seen[cy * p.w + cx] || !same(idx(p, cx, cy))) continue;
    seen[cy * p.w + cx] = 1;
    blendPx(p, cx, cy, c);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
}

export function shadePx(p: Pixels, x: number, y: number, amount: number) {
  if (!inside(p, x, y)) return;
  const i = idx(p, x, y);
  if (!p.data[i + 3]) return;
  for (let k = 0; k < 3; k++) {
    const v = p.data[i + k];
    p.data[i + k] = amount > 0 ? v + (255 - v) * amount : v * (1 + amount);
  }
}

export function matchColor(p: Pixels, from: RGBA, tol: number): number[] {
  const out: number[] = [];
  const max = Math.sqrt(3) * 255;
  const lim = (Math.max(0, tol) / 100) * max;
  const lim2 = lim * lim;
  for (let i = 0, n = p.w * p.h; i < n; i++) {
    const o = i * 4;
    if (!p.data[o + 3]) continue;
    const dr = p.data[o] - from[0], dg = p.data[o + 1] - from[1], db = p.data[o + 2] - from[2];
    if (dr * dr + dg * dg + db * db <= lim2) out.push(i);
  }
  return out;
}

export function replacePixels(p: Pixels, hits: number[], from: RGBA, to: RGBA, keepShade: boolean) {
  const k = to[3] / 255;
  for (const i of hits) {
    const o = i * 4;
    for (let c = 0; c < 3; c++) {
      const v = keepShade ? to[c] + (p.data[o + c] - from[c]) : to[c];
      p.data[o + c] = Math.max(0, Math.min(255, v));
    }
    p.data[o + 3] = Math.round(p.data[o + 3] * k);
  }
}

export function upscale(p: Pixels, factor: number): Pixels {
  const out: Pixels = { w: p.w * factor, h: p.h * factor, data: new Uint8ClampedArray(p.w * p.h * 4 * factor * factor) };
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const s = ((Math.floor(y / factor) * p.w) + Math.floor(x / factor)) * 4;
    const d = (y * out.w + x) * 4;
    out.data[d] = p.data[s]; out.data[d + 1] = p.data[s + 1]; out.data[d + 2] = p.data[s + 2]; out.data[d + 3] = p.data[s + 3];
  }
  return out;
}

export function shiftPixels(p: Pixels, dx: number, dy: number): Pixels {
  const out: Pixels = { w: p.w, h: p.h, data: new Uint8ClampedArray(p.data.length) };
  for (let y = 0; y < p.h; y++) {
    const sy = y - dy;
    if (sy < 0 || sy >= p.h) continue;
    for (let x = 0; x < p.w; x++) {
      const sx = x - dx;
      if (sx < 0 || sx >= p.w) continue;
      const di = (y * p.w + x) * 4, si = (sy * p.w + sx) * 4;
      out.data[di] = p.data[si]; out.data[di + 1] = p.data[si + 1]; out.data[di + 2] = p.data[si + 2]; out.data[di + 3] = p.data[si + 3];
    }
  }
  return out;
}

export interface Bounds { x0: number; y0: number; x1: number; y1: number }
export function opaqueBounds(p: Pixels): Bounds | null {
  let x0 = p.w, y0 = p.h, x1 = -1, y1 = -1;
  for (let y = 0; y < p.h; y++) {
    for (let x = 0; x < p.w; x++) {
      if (p.data[(y * p.w + x) * 4 + 3] === 0) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

export function scalePixelsFrom(p: Pixels, factorX: number, factorY: number, ax: number, ay: number): Pixels {
  const out: Pixels = { w: p.w, h: p.h, data: new Uint8ClampedArray(p.data.length) };
  if (factorX <= 0 || factorY <= 0) return out;
  for (let y = 0; y < p.h; y++) {
    const sy = Math.floor(ay + (y + 0.5 - ay) / factorY);
    if (sy < 0 || sy >= p.h) continue;
    for (let x = 0; x < p.w; x++) {
      const sx = Math.floor(ax + (x + 0.5 - ax) / factorX);
      if (sx < 0 || sx >= p.w) continue;
      const di = (y * p.w + x) * 4, si = (sy * p.w + sx) * 4;
      out.data[di] = p.data[si]; out.data[di + 1] = p.data[si + 1]; out.data[di + 2] = p.data[si + 2]; out.data[di + 3] = p.data[si + 3];
    }
  }
  return out;
}

export function compositeLayers(layers: Layer[]): Pixels {
  const { w, h } = layers[0].pixels;
  const out: Pixels = { w, h, data: new Uint8ClampedArray(w * h * 4) };
  for (const layer of layers) {
    if (!layer.visible) continue;
    const { data } = layer.pixels;
    for (let i = 0; i < out.data.length; i += 4) {
      const sa = data[i + 3];
      if (!sa) continue;
      if (sa >= 255) {
        out.data[i] = data[i]; out.data[i + 1] = data[i + 1]; out.data[i + 2] = data[i + 2]; out.data[i + 3] = 255;
        continue;
      }
      const s = sa / 255;
      const da = out.data[i + 3] / 255;
      const oa = s + da * (1 - s);
      if (oa > 0) {
        out.data[i] = (data[i] * s + out.data[i] * da * (1 - s)) / oa;
        out.data[i + 1] = (data[i + 1] * s + out.data[i + 1] * da * (1 - s)) / oa;
        out.data[i + 2] = (data[i + 2] * s + out.data[i + 2] * da * (1 - s)) / oa;
      }
      out.data[i + 3] = oa * 255;
    }
  }
  return out;
}

export function uniqueColors(p: Pixels, limit = 48): string[] {
  const counts = new Map<string, number>();
  for (let i = 0; i < p.data.length; i += 4) {
    if (!p.data[i + 3]) continue;
    const hex = '#' + [p.data[i], p.data[i + 1], p.data[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('');
    counts.set(hex, (counts.get(hex) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([h]) => h);
}

export const rgbaCss = (c: RGBA) => `rgba(${c[0]},${c[1]},${c[2]},${c[3] / 255})`;
