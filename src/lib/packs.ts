import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import JSZip from 'jszip';
import { formatFor, fromLegacyPath, mcmeta, toLegacyPath, versionForFormat } from './versions';
import { saveZip } from './platform';
import { useWebGate, webPackLimitReached } from './webGate';
import { hashDataURL } from './textures';
import { canCreate, loadQuota, recordCreate, useAuth } from './auth';
import { supabase } from './supabaseClient';
import { fingerprint, GalleryPack } from './gallery';
import { AnimMeta, convertAnimations, mcmetaFor } from './anim';
import { inventoryFiles, isInternalPath, PROPS_PATH, STRIP_PATH } from './invAnim';

export interface TextureEntry {
  path: string;
  data: string;
  px?: string;
  thumb?: string;
  anim?: AnimMeta;
  updatedAt: number;
}

export interface SoundEntry {
  path: string;
  data: string;
  updatedAt: number;
}

export interface Screenshot {
  id: string;
  data: string;
  status: 'pending' | 'approved' | 'rejected';
  addedAt: number;
}

export interface Pack {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  version: string;
  icon?: string;
  textures: Record<string, TextureEntry>;
  sounds?: Record<string, SoundEntry>;
  screenshots?: Screenshot[];
  extra?: Record<string, string>;
  hidden?: boolean;
  public?: boolean;
  publishedAt?: number;
  origin?: { id: string; author: string; name: string; hash: string };
  locked?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const MAX_SCREENSHOTS = 3;

export { fingerprint };

export const isUnchangedCopy = (p: Pack) => !!p.origin && fingerprint(p) === p.origin.hash;

export type PublishBlock = 'locked' | 'copy' | 'empty';
export function publishBlock(p: Pack): PublishBlock | null {
  if (p.locked) return 'locked';
  if (!Object.keys(p.textures).length) return 'empty';
  if (isUnchangedCopy(p)) return 'copy';
  return null;
}

export const isVisible = (p: Pack) => !p.hidden && !publishBlock(p);

export type SaveResult = { pack: Pack; locked: boolean };

interface PackRow {
  id: string; owner_id: string; name: string; description: string; version: string;
  icon: string | null; textures: Record<string, TextureEntry>; sounds: Record<string, SoundEntry> | null;
  screenshots: Screenshot[] | null; extra: Record<string, string> | null;
  hidden: boolean; locked: boolean; origin: Pack['origin'] | null;
  created_at: number; updated_at: number; published_at: number | null;
}

function fromRow(r: PackRow): Pack {
  return {
    id: r.id, ownerId: r.owner_id, name: r.name, description: r.description, version: r.version,
    icon: r.icon ?? undefined, textures: r.textures ?? {}, sounds: r.sounds ?? undefined,
    screenshots: r.screenshots ?? undefined, extra: r.extra ?? undefined,
    hidden: r.hidden, locked: r.locked, origin: r.origin ?? undefined,
    createdAt: r.created_at, updatedAt: r.updated_at, publishedAt: r.published_at ?? undefined,
  };
}

function toRow(p: Pack) {
  return {
    name: p.name, description: p.description, version: p.version, icon: p.icon ?? null,
    textures: p.textures, sounds: p.sounds ?? {}, screenshots: p.screenshots ?? [], extra: p.extra ?? null,
    hidden: !!p.hidden, locked: !!p.locked, origin: p.origin ?? null,
    updated_at: p.updatedAt, published_at: p.publishedAt ?? null,
  };
}

interface PacksState {
  ownerId: string | null;
  packs: Pack[];
  loaded: boolean;
  load(ownerId: string): Promise<void>;
  refresh(): Promise<void>;
  create(p: Pick<Pack, 'name' | 'description' | 'version'> & Partial<Pack>, opts?: { count?: boolean; signal?: AbortSignal }): Promise<Pack>;
  saveFromGallery(g: GalleryPack): Promise<SaveResult>;
  unlock(id: string): Promise<boolean>;
  resync(): void;
  wipe(): Promise<void>;
  patch(id: string, patch: Partial<Pack>): void;
  setTexture(id: string, entry: TextureEntry): void;
  setTextures(id: string, entries: TextureEntry[]): void;
  removeTexture(id: string, path: string): void;
  setSound(id: string, entry: SoundEntry): void;
  removeSound(id: string, path: string): void;
  addScreenshot(id: string, data: string): void;
  removeScreenshot(id: string, shotId: string): void;
  remove(id: string): Promise<void>;
  duplicate(id: string): Promise<Pack | undefined>;
}

const saveTimers = new Map<string, number>();
const syncedExtra = new Map<string, Pack['extra']>();

export const usePacks = create<PacksState>((set, get) => {
  const persistPack = (id: string) => {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, window.setTimeout(async () => {
      saveTimers.delete(id);
      const p = get().packs.find((x) => x.id === id);
      if (!p) return;
      const { extra, ...row } = toRow(p);
      const unchanged = syncedExtra.has(id) && syncedExtra.get(id) === p.extra;
      const { error } = await supabase.from('packs').update(unchanged ? row : { ...row, extra }).eq('id', id);
      if (!error && !unchanged) syncedExtra.set(id, p.extra);
    }, 400));
  };
  const mutate = (id: string, fn: (p: Pack) => Pack) => {
    const before = get().packs.find((p) => p.id === id);
    if (before && !syncedExtra.has(id)) syncedExtra.set(id, before.extra);
    set({ packs: get().packs.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)) });
    persistPack(id);
  };

  return {
    ownerId: null,
    packs: [],
    loaded: false,
    async load(ownerId) {
      if (get().ownerId === ownerId && get().loaded) return;
      set({ ownerId, loaded: false, packs: [] });
      const cached = await idbGet<Pack[]>(packsCacheKey(ownerId)).catch(() => undefined);
      if (cached && get().ownerId === ownerId && !get().loaded) set({ packs: cached, loaded: true });
      const [{ data }] = await Promise.all([
        supabase.from('packs').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }),
        loadQuota(ownerId),
      ]);
      if (get().ownerId !== ownerId) return;
      set({ packs: ((data ?? []) as PackRow[]).map(fromRow), loaded: true });
    },
    async refresh() {
      const ownerId = get().ownerId;
      if (!ownerId) return;
      const [{ data, error }] = await Promise.all([
        supabase.from('packs').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }),
        loadQuota(ownerId),
      ]);
      if (error || get().ownerId !== ownerId) return;
      set({ packs: ((data ?? []) as PackRow[]).map(fromRow), loaded: true });
    },
    async create(p, opts) {
      const ownerId = get().ownerId!;
      if (webPackLimitReached(useAuth.getState().user?.plan ?? 'free', get().packs.length)) {
        useWebGate.getState().show();
        throw new Error('web_limit');
      }
      const now = Date.now();
      const row = {
        owner_id: ownerId,
        name: p.name ?? '', description: p.description ?? '', version: p.version!,
        icon: p.icon ?? null,
        textures: p.textures ?? {}, sounds: p.sounds ?? {}, screenshots: p.screenshots ?? [], extra: p.extra ?? null,
        hidden: useAuth.getState().user?.plan === 'pro' ? !!p.hidden : false,
        locked: !!p.locked,
        origin: p.origin ?? null,
        created_at: now, updated_at: now, published_at: now,
      };
      let query = supabase.from('packs').insert(row).select('id');
      if (opts?.signal) query = query.abortSignal(opts.signal);
      const { data, error } = await query.single();
      if (error) throw new Error(/quota_exceeded/.test(error.message) ? 'quota_exceeded' : error.message);
      const pack = fromRow({ ...row, id: (data as { id: string }).id } as PackRow);
      set({ packs: [pack, ...get().packs] });
      if (!pack.locked && opts?.count !== false) recordCreate(ownerId);
      return pack;
    },
    async saveFromGallery(g) {
      const user = useAuth.getState().user!;
      const locked = !canCreate(user);
      const textures = structuredClone(g.textures);
      await Promise.all(Object.values(textures).map(async (tx) => { tx.px ??= await hashDataURL(tx.data); }));
      const pack = await get().create({
        name: g.name, description: g.description, version: g.version, icon: g.icon, textures,
        extra: g.extra ? { ...g.extra } : undefined, sounds: g.sounds ? structuredClone(g.sounds) : undefined, locked,
        origin: { id: g.id, author: g.author, name: g.name, hash: fingerprint({ textures, icon: g.icon }) },
      }, { count: !locked });
      return { pack, locked };
    },
    async unlock(id) {
      const user = useAuth.getState().user;
      if (!user || !canCreate(user)) return false;
      const now = Date.now();
      const { error } = await supabase.from('packs').update({ locked: false, updated_at: now }).eq('id', id);
      if (error) return false;
      recordCreate(user.id);
      set({ packs: get().packs.map((p) => (p.id === id ? { ...p, locked: false, updatedAt: now } : p)) });
      return true;
    },
    resync() {},
    async wipe() {
      saveTimers.forEach((t) => clearTimeout(t));
      saveTimers.clear();
      set({ packs: [], loaded: false, ownerId: null });
    },
    patch: (id, patch) => mutate(id, (p) => ({ ...p, ...patch })),
    setTexture: (id, entry) => mutate(id, (p) => ({ ...p, textures: { ...p.textures, [entry.path]: entry } })),
    setTextures: (id, entries) => mutate(id, (p) => {
      const textures = { ...p.textures };
      for (const e of entries) textures[e.path] = e;
      return { ...p, textures };
    }),
    removeTexture: (id, path) => mutate(id, (p) => {
      const { [path]: _gone, ...rest } = p.textures;
      return { ...p, textures: rest };
    }),
    setSound: (id, entry) => mutate(id, (p) => ({ ...p, sounds: { ...p.sounds, [entry.path]: entry } })),
    removeSound: (id, path) => mutate(id, (p) => {
      const { [path]: _gone, ...rest } = p.sounds ?? {};
      return { ...p, sounds: rest };
    }),
    addScreenshot: (id, data) => mutate(id, (p) => {
      const list = p.screenshots ?? [];
      if (list.length >= MAX_SCREENSHOTS) return p;
      const shot: Screenshot = { id: crypto.randomUUID(), data, status: 'pending', addedAt: Date.now() };
      return { ...p, screenshots: [...list, shot] };
    }),
    removeScreenshot: (id, shotId) => mutate(id, (p) => ({ ...p, screenshots: (p.screenshots ?? []).filter((s) => s.id !== shotId) })),
    async remove(id) {
      clearTimeout(saveTimers.get(id));
      saveTimers.delete(id);
      set({ packs: get().packs.filter((p) => p.id !== id) });
      await supabase.from('packs').delete().eq('id', id);
    },
    async duplicate(id) {
      const src = get().packs.find((p) => p.id === id);
      if (!src || src.locked) return;
      return get().create({ ...structuredClone(src), name: `${src.name} (2)` });
    },
  };
});

const packsCacheKey = (ownerId: string) => `rpm.packs.cache.${ownerId}`;
let packsCacheTimer: number | undefined;
usePacks.subscribe((state, prev) => {
  if (!state.ownerId || !state.loaded || state.packs === prev.packs) return;
  clearTimeout(packsCacheTimer);
  const ownerId = state.ownerId, packs = state.packs;
  packsCacheTimer = window.setTimeout(() => { idbSet(packsCacheKey(ownerId), packs).catch(() => {}); }, 500);
});

const TEX = 'assets/minecraft/textures/';
const SND = 'assets/minecraft/sounds/';

const b64 = (dataUrl: string) => dataUrl.split(',')[1];

export function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'resourcepack';
}

export async function buildZip(pack: Pack): Promise<Uint8Array> {
  const zip = new JSZip();
  const format = formatFor(pack.version);
  for (const [path, data] of Object.entries(pack.extra ?? {})) if (!isInternalPath(path)) zip.file(path, data, { base64: true });
  const inventory = await inventoryFiles(pack.extra);
  if (inventory) {
    zip.file(STRIP_PATH, inventory.strip, { compression: 'STORE' });
    zip.file(PROPS_PATH, inventory.props);
  }
  zip.file('pack.mcmeta', JSON.stringify(mcmeta(format, pack.description || pack.name), null, 2));
  if (pack.icon) zip.file('pack.png', b64(pack.icon), { base64: true });
  for (const t of Object.values(pack.textures)) {
    const file = TEX + toLegacyPath(t.path, format);
    zip.file(file, b64(t.data), { base64: true });
    if (t.anim) zip.file(file + '.mcmeta', JSON.stringify(mcmetaFor(t.anim), null, 2));
  }
  for (const s of Object.values(pack.sounds ?? {})) zip.file(SND + s.path, b64(s.data), { base64: true });
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function exportPack(pack: Pack, title?: string) {
  return saveZip(safeFileName(pack.name), await buildZip(pack), title);
}

export interface ImportedPack {
  name: string; description: string; version: string; icon?: string;
  textures: Record<string, TextureEntry>; extra: Record<string, string>;
}

export async function importZip(file: File): Promise<ImportedPack> {
  const zip = await JSZip.loadAsync(file);
  const mcmetaPath = Object.keys(zip.files).find((n) => /(^|\/)pack\.mcmeta$/.test(n));
  if (!mcmetaPath) throw new Error('noMcmeta');
  const root = mcmetaPath.slice(0, -'pack.mcmeta'.length);
  const meta = JSON.parse((await zip.file(mcmetaPath)!.async('string')).replace(/^﻿/, ''));
  const desc = meta?.pack?.description;
  const description = typeof desc === 'string' ? desc : Array.isArray(desc) ? desc.map((d) => d?.text ?? d).join('') : desc?.text ?? '';
  const mf = meta?.pack?.min_format;
  const format: number = meta?.pack?.pack_format ?? (Array.isArray(mf) ? mf[0] : typeof mf === 'number' ? mf : 97);

  const textures: Record<string, TextureEntry> = {};
  const extra: Record<string, string> = {};
  let icon: string | undefined;
  for (const [name, entry] of Object.entries(zip.files)) {
    if (entry.dir || !name.startsWith(root)) continue;
    const rel = name.slice(root.length);
    if (rel === 'pack.mcmeta') continue;
    if (rel === 'pack.png') { icon = 'data:image/png;base64,' + (await entry.async('base64')); continue; }
    if (rel.startsWith(TEX) && rel.endsWith('.png')) {
      const path = fromLegacyPath(rel.slice(TEX.length));
      const data = 'data:image/png;base64,' + (await entry.async('base64'));
      textures[path] = { path, data, px: await hashDataURL(data).catch(() => undefined), updatedAt: Date.now() };
    } else {
      extra[rel] = await entry.async('base64');
    }
  }
  const converted = await convertAnimations(textures, extra);
  for (const e of converted.entries) textures[e.path] = e;
  const name = file.name.replace(/\.zip$/i, '');
  return { name, description, version: versionForFormat(format), icon, textures, extra: converted.extra };
}
