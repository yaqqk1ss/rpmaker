import { create } from 'zustand';
import { clonePixels, Pixels } from '../../lib/textures';

export type Tool = 'pencil' | 'eraser' | 'fill' | 'picker' | 'line' | 'rect' | 'shade';
export type RGBA = [number, number, number, number];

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

  path: string | null;
  pixels: Pixels | null;
  original: Pixels | null;
  /** растёт при каждом изменении пикселей — сигнал для перерисовки превью */
  rev: number;
  undoStack: Uint8ClampedArray[];
  redoStack: Uint8ClampedArray[];

  set(p: Partial<EditorState>): void;
  open(path: string, pixels: Pixels, original: Pixels | null): void;
  close(): void;
  snapshot(): void;
  touch(): void;
  undo(): boolean;
  redo(): boolean;
  replace(p: Pixels): void;
  pushRecent(hex: string): void;
}

const MAX_HISTORY = 100;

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

  path: null,
  pixels: null,
  original: null,
  rev: 0,
  undoStack: [],
  redoStack: [],

  set: (p) => set(p),
  open: (path, pixels, original) => set({ path, pixels, original, undoStack: [], redoStack: [], rev: get().rev + 1 }),
  close: () => set({ path: null, pixels: null, original: null, undoStack: [], redoStack: [] }),

  /** Запомнить состояние перед изменением (для отмены) */
  snapshot() {
    const { pixels, undoStack } = get();
    if (!pixels) return;
    set({ undoStack: [...undoStack.slice(-MAX_HISTORY + 1), new Uint8ClampedArray(pixels.data)], redoStack: [] });
  },
  touch: () => set({ rev: get().rev + 1 }),

  undo() {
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
    const { pixels, undoStack, redoStack } = get();
    if (!pixels || !redoStack.length) return false;
    const next = redoStack[redoStack.length - 1];
    if (next.length !== pixels.data.length) return false;
    set({ undoStack: [...undoStack, new Uint8ClampedArray(pixels.data)], redoStack: redoStack.slice(0, -1) });
    pixels.data.set(next);
    get().touch();
    return true;
  },
  /** Полная замена картинки (загрузка PNG, апскейл) — история сбрасывается при смене размера */
  replace(p) {
    const cur = get().pixels;
    if (cur && cur.w === p.w && cur.h === p.h) { get().snapshot(); cur.data.set(p.data); get().touch(); return; }
    set({ pixels: clonePixels(p), undoStack: [], redoStack: [], rev: get().rev + 1 });
  },
  pushRecent(hex) {
    const r = get().recent.filter((c) => c !== hex);
    set({ recent: [hex, ...r].slice(0, 12) });
  },
}));

/* ============================================================
   Алгоритмы рисования
   ============================================================ */
export function idx(p: Pixels, x: number, y: number) { return (y * p.w + x) * 4; }
export function inside(p: Pixels, x: number, y: number) { return x >= 0 && y >= 0 && x < p.w && y < p.h; }

export function setPx(p: Pixels, x: number, y: number, c: RGBA) {
  if (!inside(p, x, y)) return;
  const i = idx(p, x, y);
  p.data[i] = c[0]; p.data[i + 1] = c[1]; p.data[i + 2] = c[2]; p.data[i + 3] = c[3];
}
/**
 * Рисование поверх: полупрозрачный цвет смешивается с пикселем под ним (source-over).
 * Непрозрачный цвет просто заменяет пиксель, полностью прозрачный — стирает.
 */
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

/** Точки линии (Брезенхэм) */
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

/** Квадратная кисть размера size вокруг точки */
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
  const seen = new Uint8Array(p.w * p.h); // после смешивания пиксель может остаться «таким же»
  const stack: [number, number][] = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop()!;
    if (!inside(p, cx, cy) || seen[cy * p.w + cx] || !same(idx(p, cx, cy))) continue;
    seen[cy * p.w + cx] = 1;
    blendPx(p, cx, cy, c);
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
}

/** Осветлить (amount > 0) или затемнить пиксель, сохраняя прозрачность */
export function shadePx(p: Pixels, x: number, y: number, amount: number) {
  if (!inside(p, x, y)) return;
  const i = idx(p, x, y);
  if (!p.data[i + 3]) return;
  for (let k = 0; k < 3; k++) {
    const v = p.data[i + k];
    p.data[i + k] = amount > 0 ? v + (255 - v) * amount : v * (1 + amount);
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
