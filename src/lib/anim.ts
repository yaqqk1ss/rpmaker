import { blank, clonePixels, loadPixels, pixelHash, Pixels, pixelsToDataURL, resizeNearest } from './textures';
import { fromLegacyPath } from './versions';
import type { TextureEntry } from './packs';

export interface AnimMeta { frametime: number; interpolate: boolean; width?: number; height?: number }

export const MAX_FRAMES = { free: 8, pro: 64 } as const;
export const MAX_IMPORT_FRAMES = 256;
export const DEFAULT_FRAMETIME = 2;
export const MAX_FRAMETIME = 200;

const TEX = 'assets/minecraft/textures/';

export function splitFrames(strip: Pixels, fw: number, fh: number): Pixels[] {
  const out: Pixels[] = [];
  const size = fw * fh * 4;
  for (let k = 0; (k + 1) * fh <= strip.h; k++) {
    const f = blank(fw, fh);
    f.data.set(strip.data.subarray(k * size, (k + 1) * size));
    out.push(f);
  }
  return out;
}

export function joinFrames(frames: Pixels[]): Pixels {
  const { w, h } = frames[0];
  const out = blank(w, h * frames.length);
  frames.forEach((f, k) => out.data.set(f.data, k * w * h * 4));
  return out;
}

export function withFrame(frames: Pixels[], k: number, flat: Pixels): Pixels[] {
  const { w, h } = frames[0];
  const same = flat.w === w && flat.h === h;
  return frames.map((f, i) => (i === k ? clonePixels(flat) : same ? f : resizeNearest(f, flat.w, flat.h)));
}

export function metaFor(frames: Pixels[], meta: AnimMeta): AnimMeta {
  const { w, h } = frames[0];
  return { frametime: meta.frametime, interpolate: meta.interpolate, ...(w === h ? {} : { width: w, height: h }) };
}

export function animEntry(path: string, frames: Pixels[], meta: AnimMeta): TextureEntry {
  const strip = joinFrames(frames);
  return { path, data: pixelsToDataURL(strip), px: pixelHash(strip), thumb: pixelsToDataURL(frames[0]), anim: metaFor(frames, meta), updatedAt: Date.now() };
}

export function plainEntry(path: string, flat: Pixels): TextureEntry {
  return { path, data: pixelsToDataURL(flat), px: pixelHash(flat), updatedAt: Date.now() };
}

export async function framesOf(entry: TextureEntry): Promise<Pixels[] | null> {
  if (!entry.anim) return null;
  const strip = await loadPixels(entry.data);
  const fw = entry.anim.width ?? strip.w;
  const fh = entry.anim.height ?? fw;
  if (fw !== strip.w || fh < 1) return null;
  const frames = splitFrames(strip, fw, fh);
  return frames.length ? frames : null;
}

export function recoloredEntry(entry: TextureEntry, strip: Pixels): TextureEntry {
  const base: TextureEntry = { ...entry, data: pixelsToDataURL(strip), px: pixelHash(strip), updatedAt: Date.now() };
  if (!entry.anim) return base;
  const fw = entry.anim.width ?? strip.w;
  const fh = entry.anim.height ?? fw;
  const first = splitFrames(strip, fw, fh)[0];
  return first ? { ...base, thumb: pixelsToDataURL(first) } : base;
}

export function mcmetaFor(meta: AnimMeta) {
  return {
    animation: {
      frametime: meta.frametime,
      interpolate: meta.interpolate,
      ...(meta.width && meta.height ? { width: meta.width, height: meta.height } : {}),
    },
  };
}

interface RawAnimation { frametime?: unknown; interpolate?: unknown; width?: unknown; height?: unknown; frames?: unknown }

async function convertOne(data: string, raw: RawAnimation): Promise<{ frames: Pixels[]; meta: AnimMeta } | null> {
  const strip = await loadPixels(data);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null);
  const frametime = Math.max(1, Math.min(MAX_FRAMETIME, num(raw.frametime) ?? 1));
  const fw = num(raw.width) ?? strip.w;
  const fh = num(raw.height) ?? fw;
  if (fw !== strip.w || fh < 1 || strip.h % fh !== 0) return null;
  let frames = splitFrames(strip, fw, fh);
  if (!frames.length) return null;
  if (Array.isArray(raw.frames) && raw.frames.length) {
    const timeline: Pixels[] = [];
    for (const item of raw.frames as unknown[]) {
      const obj = item && typeof item === 'object' ? (item as { index?: unknown; time?: unknown }) : null;
      const index = obj ? num(obj.index) : num(item);
      const time = (obj && num(obj.time)) || frametime;
      if (index === null || index < 0 || index >= frames.length) continue;
      const repeat = Math.max(1, Math.round(time / frametime));
      for (let r = 0; r < repeat; r++) timeline.push(frames[index]);
      if (timeline.length > MAX_IMPORT_FRAMES) return null;
    }
    if (!timeline.length) return null;
    frames = timeline;
  }
  return { frames, meta: { frametime, interpolate: raw.interpolate === true } };
}

function decodeText(b64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))).replace(/^﻿/, '');
}

export async function convertAnimations(textures: Record<string, TextureEntry>, extra: Record<string, string>): Promise<{ entries: TextureEntry[]; extra: Record<string, string> }> {
  const entries: TextureEntry[] = [];
  const rest = { ...extra };
  for (const key of Object.keys(extra)) {
    if (!key.startsWith(TEX) || !key.endsWith('.png.mcmeta')) continue;
    const path = fromLegacyPath(key.slice(TEX.length, -'.mcmeta'.length));
    const entry = textures[path];
    if (!entry || entry.anim) continue;
    try {
      const raw = JSON.parse(decodeText(extra[key]))?.animation;
      if (!raw || typeof raw !== 'object') continue;
      const res = await convertOne(entry.data, raw as RawAnimation);
      if (!res) continue;
      entries.push(animEntry(path, res.frames, res.meta));
      delete rest[key];
    } catch { continue; }
  }
  return { entries, extra: rest };
}
