import { create } from 'zustand';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import JSZip from 'jszip';
import { fromLegacyPath, versionForFormat } from './versions';
import { saveZip } from './platform';
import { useWebGate, webPackLimitReached } from './webGate';
import { hashDataURL } from './textures';
import { canCreate, loadQuota, recordCreate, useAuth } from './auth';
import { supabase } from './supabaseClient';
import { usePx } from './pixels';
import { fingerprint, GalleryPack } from './gallery';
import { AnimMeta, convertAnimations } from './anim';
import { collectPackFiles } from './packFiles';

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
  highlightUntil?: number;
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

export interface TextureChange { path: string; entry: TextureEntry | null }
export interface PackHook {
  active(id: string): boolean;
  changed(id: string, changes: TextureChange[], before: Record<string, TextureEntry>): void;
}
let packHook: PackHook | null = null;
export const setPackHook = (h: PackHook | null) => { packHook = h; };

function diffTextures(a: Record<string, TextureEntry>, b: Record<string, TextureEntry>): TextureChange[] {
  const out: TextureChange[] = [];
  for (const k of Object.keys(b)) if (a[k] !== b[k]) out.push({ path: k, entry: b[k] });
  for (const k of Object.keys(a)) if (!(k in b)) out.push({ path: k, entry: null });
  return out;
}

interface PackRow {
  id: string; owner_id: string; name: string; description: string; version: string;
  icon: string | null; textures: Record<string, TextureEntry>; sounds: Record<string, SoundEntry> | null;
  screenshots: Screenshot[] | null; extra: Record<string, string> | null;
  hidden: boolean; locked: boolean; origin: Pack['origin'] | null;
  created_at: number; updated_at: number; published_at: number | null; highlight_until?: number | null;
}

function fromRow(r: PackRow): Pack {
  return {
    id: r.id, ownerId: r.owner_id, name: r.name, description: r.description, version: r.version,
    icon: r.icon ?? undefined, textures: r.textures ?? {}, sounds: r.sounds ?? undefined,
    screenshots: r.screenshots ?? undefined, extra: r.extra ?? undefined,
    hidden: r.hidden, locked: r.locked, origin: r.origin ?? undefined, highlightUntil: r.highlight_until || undefined,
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
  shared: Pack[];
  loaded: boolean;
  setShared(pack: Pack | null, id?: string): void;
  applyRemote(id: string, changes: TextureChange[]): void;
  flush(id: string): Promise<void>;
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

let lastPxCheck = 0;
function checkFirstPack(p: Pack) {
  if (p.locked || p.origin || !Object.keys(p.textures).length) return;
  if (usePx.getState().achievements.has('first_pack') || Date.now() - lastPxCheck < 300000) return;
  lastPxCheck = Date.now();
  usePx.getState().refresh().catch(() => {});
}

const saveTimers = new Map<string, number>();
const syncedExtra = new Map<string, Pack['extra']>();

export const usePacks = create<PacksState>((set, get) => {
  const saveNow = async (id: string) => {
    const p = get().packs.find((x) => x.id === id);
    if (!p) return;
    const { extra, ...row } = toRow(p);
    const unchanged = syncedExtra.has(id) && syncedExtra.get(id) === p.extra;
    const { error } = await supabase.from('packs').update(unchanged ? row : { ...row, extra }).eq('id', id);
    if (!error && !unchanged) syncedExtra.set(id, p.extra);
    if (!error) checkFirstPack(p);
  };
  const persistPack = (id: string) => {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, window.setTimeout(() => {
      saveTimers.delete(id);
      void saveNow(id);
    }, 400));
  };
  const mutate = (id: string, fn: (p: Pack) => Pack) => {
    const own = get().packs.find((p) => p.id === id);
    const before = own ?? get().shared.find((p) => p.id === id);
    if (!before) return;
    if (own && !syncedExtra.has(id)) syncedExtra.set(id, own.extra);
    const next = { ...fn(before), updatedAt: Date.now() };
    if (own) {
      set({ packs: get().packs.map((p) => (p.id === id ? next : p)) });
      persistPack(id);
    } else {
      set({ shared: get().shared.map((p) => (p.id === id ? next : p)) });
    }
    if (packHook?.active(id) && next.textures !== before.textures) {
      const changes = diffTextures(before.textures, next.textures);
      if (changes.length) packHook.changed(id, changes, before.textures);
    }
  };

  return {
    ownerId: null,
    packs: [],
    shared: [],
    loaded: false,
    setShared(pack, id) {
      if (!pack) { set({ shared: get().shared.filter((p) => p.id !== id) }); return; }
      set({ shared: [...get().shared.filter((p) => p.id !== pack.id), pack] });
    },
    applyRemote(id, changes) {
      const own = get().packs.some((p) => p.id === id);
      const apply = (p: Pack): Pack => {
        const textures = { ...p.textures };
        for (const c of changes) {
          if (c.entry) textures[c.path] = c.entry;
          else delete textures[c.path];
        }
        return { ...p, textures, updatedAt: Date.now() };
      };
      if (own) {
        set({ packs: get().packs.map((p) => (p.id === id ? apply(p) : p)) });
        persistPack(id);
      } else {
        set({ shared: get().shared.map((p) => (p.id === id ? apply(p) : p)) });
      }
    },
    async flush(id) {
      if (!saveTimers.has(id)) return;
      clearTimeout(saveTimers.get(id));
      saveTimers.delete(id);
      await saveNow(id);
    },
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
      usePx.getState().refresh().catch(() => {});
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
      if (!pack.locked && !pack.origin && Object.keys(pack.textures).length) usePx.getState().refresh().catch(() => {});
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
      set({ packs: [], shared: [], loaded: false, ownerId: null });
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

export const getPack = (id: string | undefined): Pack | undefined => {
  if (!id) return undefined;
  const s = usePacks.getState();
  return s.packs.find((p) => p.id === id) ?? s.shared.find((p) => p.id === id);
};
export const usePack = (id: string | undefined) => usePacks((s) => (id ? s.packs.find((p) => p.id === id) ?? s.shared.find((p) => p.id === id) : undefined));

const packsCacheKey = (ownerId: string) => `rpm.packs.cache.${ownerId}`;
let packsCacheTimer: number | undefined;
usePacks.subscribe((state, prev) => {
  if (!state.ownerId || !state.loaded || state.packs === prev.packs) return;
  clearTimeout(packsCacheTimer);
  const ownerId = state.ownerId, packs = state.packs;
  packsCacheTimer = window.setTimeout(() => { idbSet(packsCacheKey(ownerId), packs).catch(() => {}); }, 500);
});

const TEX = 'assets/minecraft/textures/';

export function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'resourcepack';
}

export async function buildZip(pack: Pack): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const f of collectPackFiles(pack)) zip.file(f.path, await f.bytes(), f.store ? { compression: 'STORE' } : undefined);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function exportPack(pack: Pack, title?: string) {
  const ok = await saveZip(safeFileName(pack.name), await buildZip(pack), title);
  if (ok) void usePx.getState().claim('first_export');
  return ok;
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
