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

export interface TextureEntry {
  path: string;      // относительно assets/minecraft/textures, напр. block/stone.png
  data: string;      // png data URL
  /** pixelHash() картинки — для сравнения с оригиналом независимо от PNG-кодировки */
  px?: string;
  updatedAt: number;
}

export interface SoundEntry {
  path: string;      // относительно assets/minecraft/sounds, напр. block/anvil/land.ogg
  data: string;      // audio/ogg data URL
  updatedAt: number;
}

/** Скриншот/фото пака для галереи — показывается только после проверки модератором */
export interface Screenshot {
  id: string;
  data: string;      // image data URL
  status: 'pending' | 'approved' | 'rejected';
  addedAt: number;
}

export interface Pack {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  version: string;   // версия Java, напр. 1.21.4
  icon?: string;     // pack.png (data URL)
  textures: Record<string, TextureEntry>;
  /** Звуки, заменённые на свои (Pro) — ogg поверх оригинального пути, как и текстуры */
  sounds?: Record<string, SoundEntry>;
  /** Скриншоты/фото пака для публичного превью (вместо автогенерируемого) */
  screenshots?: Screenshot[];
  /** Файлы импортированного пака, которые редактор не трогает (модели…) — сохраняются при экспорте */
  extra?: Record<string, string>; // путь в архиве -> base64
  /** Скрыт из галереи и профиля (только Pro). По умолчанию паки публичные */
  hidden?: boolean;
  /** устаревшее поле (раньше публикация была «по кнопке») — не используется */
  public?: boolean;
  publishedAt?: number;
  /** Пак сохранён из галереи: откуда и «отпечаток» текстур в момент сохранения */
  origin?: { id: string; author: string; name: string; hash: string };
  /** Сохранён сверх дневного лимита: можно только скачать, редактировать нельзя */
  locked?: boolean;
  createdAt: number;
  updatedAt: number;
}

export const MAX_SCREENSHOTS = 3;

export { fingerprint };

/** Копия чужого пака, в которой ничего не перерисовали */
export const isUnchangedCopy = (p: Pack) => !!p.origin && fingerprint(p) === p.origin.hash;

export type PublishBlock = 'locked' | 'copy' | 'empty';
/** Почему пак не показывается другим, даже если он не скрыт (null — показывается) */
export function publishBlock(p: Pack): PublishBlock | null {
  if (p.locked) return 'locked';
  if (!Object.keys(p.textures).length) return 'empty';
  if (isUnchangedCopy(p)) return 'copy';
  return null;
}

/** Видят ли пак другие: не скрыт и не заблокирован правилами */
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
  /** Принудительно перечитать список с сервера (кнопка «Обновить») */
  refresh(): Promise<void>;
  create(p: Pick<Pack, 'name' | 'description' | 'version'> & Partial<Pack>, opts?: { count?: boolean; signal?: AbortSignal }): Promise<Pack>;
  /** Сохранить пак из галереи в свою библиотеку. Если лимит исчерпан — пак будет только для скачивания */
  saveFromGallery(g: GalleryPack): Promise<SaveResult>;
  /** Снять блокировку за слот дневного лимита */
  unlock(id: string): Promise<boolean>;
  /** Было нужно для старой локальной «галереи»-копии — теперь галерея читает паки напрямую, не используется */
  resync(): void;
  /** Удаление аккаунта: локально забыть паки (на сервере их уже снёс каскад после удаления профиля) */
  wipe(): Promise<void>;
  patch(id: string, patch: Partial<Pack>): void;
  setTexture(id: string, entry: TextureEntry): void;
  removeTexture(id: string, path: string): void;
  setSound(id: string, entry: SoundEntry): void;
  removeSound(id: string, path: string): void;
  addScreenshot(id: string, data: string): void;
  removeScreenshot(id: string, shotId: string): void;
  remove(id: string): Promise<void>;
  duplicate(id: string): Promise<Pack | undefined>;
}

const saveTimers = new Map<string, number>();

export const usePacks = create<PacksState>((set, get) => {
  /** Сохранить именно этот пак в Supabase (с дебаунсом) — не весь список, как раньше в IndexedDB */
  const persistPack = (id: string) => {
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, window.setTimeout(async () => {
      saveTimers.delete(id);
      const p = get().packs.find((x) => x.id === id);
      if (!p) return;
      await supabase.from('packs').update(toRow(p)).eq('id', id);
    }, 400));
  };
  const mutate = (id: string, fn: (p: Pack) => Pack) => {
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
      // показываем прошлый раз закэшированный список сразу (пока грузится свежий) — иначе
      // карточки паков по 5-6 секунд выглядят так, будто библиотека пустая, а не грузится
      const cached = await idbGet<Pack[]>(packsCacheKey(ownerId)).catch(() => undefined);
      if (cached && get().ownerId === ownerId && !get().loaded) set({ packs: cached, loaded: true });
      const [{ data }] = await Promise.all([
        supabase.from('packs').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }),
        loadQuota(ownerId),
      ]);
      if (get().ownerId !== ownerId) return; // успели уйти со страницы/сменить пользователя
      set({ packs: ((data ?? []) as PackRow[]).map(fromRow), loaded: true });
    },
    async refresh() {
      const ownerId = get().ownerId;
      if (!ownerId) return;
      const [{ data, error }] = await Promise.all([
        supabase.from('packs').select('*').eq('owner_id', ownerId).order('created_at', { ascending: false }),
        loadQuota(ownerId),
      ]);
      if (error || get().ownerId !== ownerId) return; // при ошибке не затираем то, что уже на экране
      set({ packs: ((data ?? []) as PackRow[]).map(fromRow), loaded: true });
    },
    async create(p, opts) {
      const ownerId = get().ownerId!;
      // веб-демо: один пак — дальше приложение (воронка, а не защита; см. WEB_PACK_LIMIT)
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
        // скрытым новый пак может быть только у Pro
        hidden: useAuth.getState().user?.plan === 'pro' ? !!p.hidden : false,
        locked: !!p.locked,
        origin: p.origin ?? null,
        created_at: now, updated_at: now, published_at: now,
      };
      // назад просим только id (сервер присваивает его сам) — остальные поля уже есть у нас
      // на клиенте, повторно скачивать текстуры большого пака незачем (и вдвое дольше при импорте)
      let query = supabase.from('packs').insert(row).select('id');
      if (opts?.signal) query = query.abortSignal(opts.signal);
      const { data, error } = await query.single();
      if (error) throw new Error(/quota_exceeded/.test(error.message) ? 'quota_exceeded' : error.message);
      const pack = fromRow({ ...row, id: (data as { id: string }).id } as PackRow);
      set({ packs: [pack, ...get().packs] });
      // дневной лимит реально списал сервер (см. триггер) — здесь только обновляем кэш для счётчика в UI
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
      if (error) return false; // лимит кончился на сервере (например, гонка между вкладками/устройствами)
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

/** Кэш карточек паков (IndexedDB) — чтобы при следующем заходе список показывался мгновенно,
 *  а не 5-6 секунд пустым, пока грузится с сервера. Подписка покрывает любую мутацию списка
 *  разом, не только load(), — отдельно дублировать запись в каждом методе не нужно. */
const packsCacheKey = (ownerId: string) => `rpm.packs.cache.${ownerId}`;
let packsCacheTimer: number | undefined;
usePacks.subscribe((state, prev) => {
  if (!state.ownerId || !state.loaded || state.packs === prev.packs) return;
  clearTimeout(packsCacheTimer);
  const ownerId = state.ownerId, packs = state.packs;
  packsCacheTimer = window.setTimeout(() => { idbSet(packsCacheKey(ownerId), packs).catch(() => {}); }, 500);
});

/* ============================================================
   Экспорт / импорт .zip
   ============================================================ */
const TEX = 'assets/minecraft/textures/';
const SND = 'assets/minecraft/sounds/';

const b64 = (dataUrl: string) => dataUrl.split(',')[1];

export function safeFileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, '').trim() || 'resourcepack';
}

export async function buildZip(pack: Pack): Promise<Uint8Array> {
  const zip = new JSZip();
  const format = formatFor(pack.version);
  for (const [path, data] of Object.entries(pack.extra ?? {})) zip.file(path, data, { base64: true });
  zip.file('pack.mcmeta', JSON.stringify(mcmeta(format, pack.description || pack.name), null, 2));
  if (pack.icon) zip.file('pack.png', b64(pack.icon), { base64: true });
  for (const t of Object.values(pack.textures)) zip.file(TEX + toLegacyPath(t.path, format), b64(t.data), { base64: true });
  // звук переопределяется файлом по тому же пути, что и у оригинала — как и текстуры, без sounds.json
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
  // пак может лежать в подпапке архива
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
  const name = file.name.replace(/\.zip$/i, '');
  return { name, description, version: versionForFormat(format), icon, textures, extra };
}
