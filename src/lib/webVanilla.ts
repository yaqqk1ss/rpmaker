import JSZip from 'jszip';
import { get as idbGet, keys as idbKeys, set as idbSet } from 'idb-keyval';
import type { Release, VanillaProgress, VanillaSource } from './platform';

/*
 * Ванильные текстуры в браузере — тот же набор, что в приложении: официальный client.jar с серверов
 * Mojang (piston-meta/piston-data отдают CORS: *), как это делает electron/main.cjs. Из jar
 * оставляем только текстуры и version.json, кладём в IndexedDB — повторно версия не скачивается.
 * Звуки в вебе не качаем (они тянутся из отдельного индекса ассетов — это в приложении).
 */

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const TEX_PREFIX = 'assets/minecraft/textures/';
const KEY = (id: string) => `rpm.vanilla.${id}`;

interface Entry { format: [number, number] | null; files: Record<string, Uint8Array> }
interface ManifestVersion { id: string; type: string; url: string; releaseTime: string }

const loaded = new Map<string, Entry>();
const downloads = new Map<string, Promise<void>>();
const listeners = new Set<(p: VanillaProgress) => void>();
const emit = (p: VanillaProgress) => listeners.forEach((l) => l(p));

let manifest: Promise<{ versions: ManifestVersion[] }> | undefined;
function getManifest() {
  manifest ??= fetch(MANIFEST_URL)
    .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .catch((e) => { manifest = undefined; throw e; });
  return manifest;
}

/** Формат пака из version.json: [major, minor] или null (до 1.14 его нет) */
function parsePackVersion(json: { pack_version?: number | { resource_major?: number; resource_minor?: number; resource?: number } }): [number, number] | null {
  const pv = json?.pack_version;
  if (pv == null) return null;
  if (typeof pv === 'number') return [pv, 0];
  if (pv.resource_major != null) return [pv.resource_major, pv.resource_minor ?? 0];
  if (pv.resource != null) return [pv.resource, 0];
  return null;
}

/** Скачать client.jar версии и проверить контрольную сумму. Общий для текстур и моделей (3D-превью). */
export async function fetchJar(id: string, emit: (p: VanillaProgress) => void = () => {}): Promise<{ zip: JSZip; size: number }> {
  const entry = (await getManifest()).versions.find((v) => v.id === id);
  if (!entry) throw new Error('unknown-version');
  const meta = await (await fetch(entry.url)).json();
  const client = meta.downloads?.client as { url: string; sha1: string; size: number } | undefined;
  if (!client) throw new Error('no-client');

  emit({ id, stage: 'download', received: 0, total: client.size });
  const res = await fetch(client.url);
  if (!res.ok || !res.body) throw new Error('HTTP ' + res.status);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0, lastSent = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (received - lastSent > 256 * 1024) { lastSent = received; emit({ id, stage: 'download', received, total: client.size }); }
  }
  const jar = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { jar.set(c, off); off += c.length; }
  const sha = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-1', jar))).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sha !== client.sha1) throw new Error('checksum');

  emit({ id, stage: 'extract', received, total: client.size });
  return { zip: await JSZip.loadAsync(jar), size: client.size };
}

const MODELS_PREFIX = 'assets/minecraft/models/';
/** Модели блоков и предметов из jar: 'block/torch' → JSON. Нужны 3D-превью (см. lib/blockModel.ts) */
export async function extractModels(zip: JSZip): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir || !name.startsWith(MODELS_PREFIX) || !name.endsWith('.json')) continue;
    const key = name.slice(MODELS_PREFIX.length, -5);
    if (!key.startsWith('block/') && !key.startsWith('item/')) continue;
    try { out[key] = JSON.parse(await f.async('string')); } catch { /* битая модель — пропускаем */ }
  }
  return out;
}
export const MODELS_KEY = (id: string) => `rpm.models.${id}`;

async function download(id: string): Promise<void> {
  const { zip, size } = await fetchJar(id, emit);
  const client = { size };
  const received = size;
  const files: Record<string, Uint8Array> = {};
  let format: [number, number] | null = null;
  for (const [name, f] of Object.entries(zip.files)) {
    if (f.dir) continue;
    if (name.startsWith(TEX_PREFIX) && name.endsWith('.png')) files[name.slice(TEX_PREFIX.length)] = await f.async('uint8array');
    else if (name === 'version.json') {
      try { format = parsePackVersion(JSON.parse(await f.async('string'))); } catch { /* нет формата — не страшно */ }
    }
  }
  // модели кладём рядом, чтобы 3D-превью не качало тот же jar второй раз
  await idbSet(MODELS_KEY(id), await extractModels(zip)).catch(() => {});
  const out: Entry = { format, files };
  await idbSet(KEY(id), out).catch(() => {}); // кэш необязателен — не вышло, скачаем в следующий раз
  loaded.set(id, out);
  emit({ id, stage: 'done', received, total: client.size });
}

async function entryFor(id: string): Promise<Entry | undefined> {
  if (loaded.has(id)) return loaded.get(id);
  const stored = await idbGet<Entry>(KEY(id)).catch(() => undefined);
  if (stored) loaded.set(id, stored);
  return stored;
}

function toDataURL(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return 'data:image/png;base64,' + btoa(bin);
}

export const webVanilla = {
  async releases(): Promise<Release[] | null> {
    try {
      return (await getManifest()).versions
        .filter((v) => v.type === 'release' && v.releaseTime >= '2013-07-01')
        .map((v) => ({ id: v.id, releaseTime: v.releaseTime }));
    } catch { return null; }
  },
  async ensure(id: string): Promise<{ ok: boolean; format?: [number, number] | null; error?: string }> {
    let e = await entryFor(id);
    if (!e) {
      if (!downloads.has(id)) downloads.set(id, download(id).finally(() => downloads.delete(id)));
      try { await downloads.get(id); } catch (err) {
        emit({ id, stage: 'error' });
        return { ok: false, error: String((err as Error).message || err) };
      }
      e = await entryFor(id);
    }
    return e ? { ok: true, format: e.format } : { ok: false, error: 'missing' };
  },
  async versions(): Promise<VanillaSource[]> {
    const ks = await idbKeys().catch(() => [] as IDBValidKey[]);
    return ks.filter((k): k is string => typeof k === 'string' && k.startsWith('rpm.vanilla.')).map((k) => ({ id: k.slice('rpm.vanilla.'.length), kind: 'auto' as const }));
  },
  async list(version: string): Promise<string[]> {
    return Object.keys((await entryFor(version))?.files ?? {});
  },
  async read(version: string, rel: string): Promise<string | null> {
    const bytes = (await entryFor(version))?.files[rel];
    return bytes ? toDataURL(bytes) : null;
  },
  async readSound(): Promise<string | null> { return null; },
  async openFolder(): Promise<void> { /* в браузере папки нет */ },
  onProgress(cb: (p: VanillaProgress) => void): () => void {
    listeners.add(cb);
    return () => { listeners.delete(cb); };
  },
};
