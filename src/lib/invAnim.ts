import shadeUrl from '../assets/inventory-shade.png';
import { blank, getCatalog, loadPixels, Pixels, readBase, resizeNearest } from './textures';
import { plainEntry } from './anim';
import type { Pack, TextureEntry } from './packs';

export const INV_W = 704;
export const INV_H = 664;
export const INV_TEXTURE = 'gui/container/inventory.png';
export const INV_TEXTURE_SIZE = 1024;
export const INV_LIMIT = { free: 24, pro: 80 };
export const MAX_TICKS = 10;
export const DEFAULT_TICKS = 2;
export const JPEG_QUALITY = 0.82;

const INTERNAL = 'rpmaker/';
const DIR = INTERNAL + 'inventory-animation/';
const META_PATH = DIR + 'meta.json';
const framePath = (i: number) => `${DIR}${String(i).padStart(3, '0')}.jpg`;

export const STRIP_PATH = 'assets/minecraft/optifine/anim/gui/inventory/inventory.png';
export const PROPS_PATH = 'assets/minecraft/optifine/anim/gui/inventory/inventory.properties';

export interface InvAnimMeta { frames: number; ticks: number; shade: boolean }
export type Fit = 'cover' | 'stretch';

export const isInternalPath = (path: string) => path.startsWith(INTERNAL);

export function readInvAnim(extra?: Record<string, string>): InvAnimMeta | null {
  const raw = extra?.[META_PATH];
  if (!raw) return null;
  try {
    const m = JSON.parse(atob(raw)) as InvAnimMeta;
    if (!(m.frames > 0) || !(m.ticks > 0)) return null;
    for (let i = 0; i < m.frames; i++) if (!extra![framePath(i)]) return null;
    return { frames: m.frames, ticks: m.ticks, shade: !!m.shade };
  } catch { return null; }
}

export function withoutInvAnim(extra?: Record<string, string>): Record<string, string> | undefined {
  if (!extra) return extra;
  const rest: Record<string, string> = {};
  for (const [k, v] of Object.entries(extra)) if (!k.startsWith(DIR)) rest[k] = v;
  return Object.keys(rest).length ? rest : undefined;
}

export function withInvAnim(extra: Record<string, string> | undefined, frames: string[], meta: InvAnimMeta): Record<string, string> {
  const rest = { ...(withoutInvAnim(extra) ?? {}) };
  delete rest[STRIP_PATH];
  delete rest[PROPS_PATH];
  frames.forEach((url, i) => { rest[framePath(i)] = url.slice(url.indexOf(',') + 1); });
  rest[META_PATH] = btoa(JSON.stringify(meta));
  return rest;
}

export function invFrameUrl(extra: Record<string, string>, i: number): string {
  return 'data:image/jpeg;base64,' + extra[framePath(i)];
}

let shadeImage: Promise<HTMLImageElement> | null = null;
export function loadShade(): Promise<HTMLImageElement> {
  shadeImage ??= new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => { shadeImage = null; reject(new Error('shade')); };
    img.src = shadeUrl;
  });
  return shadeImage;
}

function newCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function drawFit(ctx: CanvasRenderingContext2D, src: CanvasImageSource, sw: number, sh: number, fit: Fit, w: number, h: number) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (fit === 'stretch') { ctx.drawImage(src, 0, 0, sw, sh, 0, 0, w, h); return; }
  const k = Math.max(w / sw, h / sh);
  const cw = w / k, ch = h / k;
  ctx.drawImage(src, (sw - cw) / 2, (sh - ch) / 2, cw, ch, 0, 0, w, h);
}

export interface Source {
  kind: 'video' | 'gif';
  duration: number;
  width: number;
  height: number;
  draw(t: number, ctx: CanvasRenderingContext2D, fit: Fit, w: number, h: number): Promise<void>;
  dispose(): void;
}

interface GifFrame { duration: number | null; displayWidth: number; displayHeight: number; close(): void }
interface GifDecoder {
  tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null };
  decode(o: { frameIndex: number }): Promise<{ image: GifFrame }>;
  close(): void;
}
type GifDecoderCtor = new (init: { data: BufferSource; type: string }) => GifDecoder;

async function openGif(file: File): Promise<Source> {
  const Ctor = (window as unknown as { ImageDecoder?: GifDecoderCtor }).ImageDecoder;
  if (!Ctor) throw new Error('gifUnsupported');
  const decoder = new Ctor({ data: await file.arrayBuffer(), type: 'image/gif' });
  await decoder.tracks.ready;
  const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
  if (!count) throw new Error('decode');
  const starts: number[] = [];
  let total = 0, width = 0, height = 0;
  for (let i = 0; i < count; i++) {
    const { image } = await decoder.decode({ frameIndex: i });
    const d = image.duration && image.duration > 0 ? image.duration / 1e6 : 0.1;
    starts.push(total);
    total += d;
    width = image.displayWidth; height = image.displayHeight;
    image.close();
  }
  return {
    kind: 'gif', duration: total, width, height,
    async draw(t, ctx, fit, w, h) {
      let f = starts.length - 1;
      while (f > 0 && starts[f] > t) f--;
      const { image } = await decoder.decode({ frameIndex: f });
      drawFit(ctx, image as unknown as CanvasImageSource, image.displayWidth, image.displayHeight, fit, w, h);
      image.close();
    },
    dispose() { decoder.close(); },
  };
}

async function openVideo(file: File): Promise<Source> {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
  try {
    await new Promise<void>((resolve, reject) => {
      v.onloadeddata = () => resolve();
      v.onerror = () => reject(new Error('decode'));
    });
  } catch (e) { URL.revokeObjectURL(url); throw e; }
  if (!isFinite(v.duration)) {
    await new Promise<void>((resolve) => {
      const done = () => { v.removeEventListener('timeupdate', done); clearTimeout(timer); resolve(); };
      const timer = window.setTimeout(done, 4000);
      v.addEventListener('timeupdate', done);
      v.currentTime = 1e7;
    });
    v.currentTime = 0;
  }
  if (!isFinite(v.duration) || v.duration <= 0 || !v.videoWidth) { URL.revokeObjectURL(url); throw new Error('decode'); }
  const seek = (t: number) => new Promise<void>((resolve) => {
    if (Math.abs(v.currentTime - t) < 0.001 && v.readyState >= 2) return resolve();
    const done = () => { v.removeEventListener('seeked', done); clearTimeout(timer); resolve(); };
    const timer = window.setTimeout(done, 4000);
    v.addEventListener('seeked', done);
    v.currentTime = t;
  });
  return {
    kind: 'video', duration: v.duration, width: v.videoWidth, height: v.videoHeight,
    async draw(t, ctx, fit, w, h) {
      await seek(Math.min(Math.max(0, t), Math.max(0, v.duration - 0.001)));
      drawFit(ctx, v, v.videoWidth, v.videoHeight, fit, w, h);
    },
    dispose() { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); },
  };
}

export async function openSource(file: File): Promise<Source> {
  const isGif = file.type === 'image/gif' || /\.gif$/i.test(file.name);
  return isGif ? openGif(file) : openVideo(file);
}

export interface Extracted { urls: string[]; previews: ImageBitmap[] }
export interface ExtractOpts { start: number; ticks: number; count: number; fit: Fit; previewW: number; previewH: number }

export async function extractFrames(src: Source, o: ExtractOpts, onProgress: (done: number) => void, cancelled: () => boolean): Promise<Extracted | null> {
  const full = newCanvas(INV_W, INV_H);
  const fullCtx = full.getContext('2d')!;
  const small = newCanvas(o.previewW, o.previewH);
  const smallCtx = small.getContext('2d')!;
  smallCtx.imageSmoothingQuality = 'high';
  const urls: string[] = [];
  const previews: ImageBitmap[] = [];
  const step = o.ticks / 20;
  for (let i = 0; i < o.count; i++) {
    if (cancelled()) { previews.forEach((b) => b.close()); return null; }
    await src.draw(o.start + i * step, fullCtx, o.fit, INV_W, INV_H);
    urls.push(full.toDataURL('image/jpeg', JPEG_QUALITY));
    smallCtx.drawImage(full, 0, 0, o.previewW, o.previewH);
    previews.push(await createImageBitmap(small));
    onProgress(i + 1);
  }
  return { urls, previews };
}

export async function inventoryTextureFor(pack: Pack): Promise<TextureEntry | null> {
  const have = pack.textures[INV_TEXTURE];
  let px: Pixels | null = null;
  if (have) px = await loadPixels(have.data);
  else {
    try {
      const cat = await getCatalog(pack.version);
      const data = await readBase(cat, INV_TEXTURE);
      if (data) px = await loadPixels(data);
    } catch { px = null; }
  }
  px ??= blank(INV_TEXTURE_SIZE, INV_TEXTURE_SIZE);
  if (px.w === INV_TEXTURE_SIZE && px.h === INV_TEXTURE_SIZE) return have ? null : plainEntry(INV_TEXTURE, px);
  return plainEntry(INV_TEXTURE, resizeNearest(px, INV_TEXTURE_SIZE, INV_TEXTURE_SIZE));
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const buf of parts) for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  const t = new TextEncoder().encode(type);
  dv.setUint32(0, data.length);
  out.set(t, 4);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32([t, data]));
  return out;
}

function deflater() {
  const cs = new CompressionStream('deflate');
  const writer = cs.writable.getWriter();
  const collected = (async () => {
    const reader = cs.readable.getReader();
    const parts: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      size += value.length;
    }
    const joined = new Uint8Array(size);
    let o = 0;
    for (const p of parts) { joined.set(p, o); o += p.length; }
    return joined;
  })();
  return {
    write: (b: Uint8Array) => writer.write(b as Uint8Array<ArrayBuffer>),
    finish: async () => { await writer.close(); return collected; },
  };
}

async function jpegToBitmap(b64: string): Promise<ImageBitmap> {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
}

export async function buildInvStrip(extra: Record<string, string>, meta: InvAnimMeta): Promise<Uint8Array> {
  const shade = meta.shade ? await loadShade() : null;
  const canvas = newCanvas(INV_W, INV_H);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const rowBytes = INV_W * 3;
  const deflate = deflater();
  let prev = new Uint8Array(rowBytes);
  for (let f = 0; f < meta.frames; f++) {
    const bmp = await jpegToBitmap(extra[framePath(f)]);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, INV_W, INV_H);
    ctx.drawImage(bmp, 0, 0, INV_W, INV_H);
    bmp.close();
    if (shade) ctx.drawImage(shade, 0, 0);
    const rgba = ctx.getImageData(0, 0, INV_W, INV_H).data;
    const buf = new Uint8Array((rowBytes + 1) * INV_H);
    let o = 0;
    for (let y = 0; y < INV_H; y++) {
      buf[o++] = 2;
      const cur = new Uint8Array(rowBytes);
      for (let x = 0, s = y * INV_W * 4, d = 0; x < INV_W; x++, s += 4) { cur[d++] = rgba[s]; cur[d++] = rgba[s + 1]; cur[d++] = rgba[s + 2]; }
      for (let i = 0; i < rowBytes; i++) buf[o++] = (cur[i] - prev[i]) & 0xff;
      prev = cur;
    }
    await deflate.write(buf);
  }
  const idat = await deflate.finish();
  const head = new Uint8Array(13);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, INV_W);
  dv.setUint32(4, INV_H * meta.frames);
  head[8] = 8; head[9] = 2;
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', head), pngChunk('IDAT', idat), pngChunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export function invProperties(meta: InvAnimMeta): string {
  return [
    'from=./inventory.png',
    `to=textures/${INV_TEXTURE}`,
    'x=0', 'y=0', `w=${INV_W}`, `h=${INV_H}`,
    `duration=${meta.ticks}`,
    'interpolate=false',
  ].join('\n') + '\n';
}

export async function inventoryFiles(extra?: Record<string, string>): Promise<{ strip: Uint8Array; props: string } | null> {
  const meta = readInvAnim(extra);
  if (!meta || !extra) return null;
  return { strip: await buildInvStrip(extra, meta), props: invProperties(meta) };
}
