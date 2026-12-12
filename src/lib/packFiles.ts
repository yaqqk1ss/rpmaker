import { formatFor, mcmeta, toLegacyPath } from './versions';
import { mcmetaFor } from './anim';
import { buildInvStrip, invProperties, isInternalPath, PROPS_PATH, readInvAnim, STRIP_PATH } from './invAnim';
import type { Pack, TextureEntry } from './packs';

export interface PackFile {
  path: string;
  sig: string;
  store?: boolean;
  bytes(): Promise<Uint8Array>;
}

const TEX = 'assets/minecraft/textures/';
const SND = 'assets/minecraft/sounds/';
const encoder = new TextEncoder();

export function fnv(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36) + ':' + s.length;
}

export function bytesFromBase64(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const dataPart = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);

const textureSigs = new WeakMap<TextureEntry, string>();
const extraSigs = new WeakMap<object, Map<string, string>>();
const inventorySigs = new WeakMap<object, string>();

function textureSig(t: TextureEntry): string {
  let s = textureSigs.get(t);
  if (!s) { s = fnv(t.data) + (t.anim ? JSON.stringify(t.anim) : ''); textureSigs.set(t, s); }
  return s;
}

function extraSig(extra: Record<string, string>, path: string): string {
  let m = extraSigs.get(extra);
  if (!m) { m = new Map(); extraSigs.set(extra, m); }
  let s = m.get(path);
  if (!s) { s = fnv(extra[path]); m.set(path, s); }
  return s;
}

function inventorySig(extra: Record<string, string>): string {
  let s = inventorySigs.get(extra);
  if (!s) {
    s = Object.keys(extra).filter(isInternalPath).sort().map((k) => k + fnv(extra[k])).join('|');
    inventorySigs.set(extra, s);
  }
  return s;
}

export function collectPackFiles(pack: Pack): PackFile[] {
  const out = new Map<string, PackFile>();
  const format = formatFor(pack.version);
  const add = (f: PackFile) => out.set(f.path, f);
  const text = (path: string, body: string) => add({ path, sig: fnv(body), bytes: async () => encoder.encode(body) });
  const base64 = (path: string, data: string, sig: string) => add({ path, sig, bytes: async () => bytesFromBase64(data) });

  const extra = pack.extra;
  if (extra) {
    for (const path of Object.keys(extra)) if (!isInternalPath(path)) base64(path, extra[path], extraSig(extra, path));
    const meta = readInvAnim(extra);
    if (meta) {
      add({ path: STRIP_PATH, sig: 'inv:' + inventorySig(extra), store: true, bytes: () => buildInvStrip(extra, meta) });
      text(PROPS_PATH, invProperties(meta));
    }
  }
  text('pack.mcmeta', JSON.stringify(mcmeta(format, pack.description || pack.name), null, 2));
  if (pack.icon) base64('pack.png', dataPart(pack.icon), fnv(pack.icon));
  for (const t of Object.values(pack.textures)) {
    const file = TEX + toLegacyPath(t.path, format);
    base64(file, dataPart(t.data), textureSig(t));
    if (t.anim) text(file + '.mcmeta', JSON.stringify(mcmetaFor(t.anim), null, 2));
  }
  for (const s of Object.values(pack.sounds ?? {})) base64(SND + s.path, dataPart(s.data), fnv(s.data));
  return [...out.values()];
}
