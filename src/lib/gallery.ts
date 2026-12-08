import { supabase } from './supabaseClient';
import type { Pack, Screenshot } from './packs';

/*
 * Галерея публичных паков, оценки и модерация — теперь прямой запрос к той же
 * таблице public.packs, что и src/lib/packs.ts (без отдельной «серверной» копии,
 * как было в локальной версии): видимость считается на лету из hidden/blocked/
 * locked/origin, автор подтягивается из public_profiles, рейтинг — из ratings.
 */

export interface Rating { avg: number; count: number }

export interface GalleryPack {
  id: string;
  ownerId: string;
  author: string;
  authorAvatar?: string;
  name: string;
  description: string;
  version: string;
  icon?: string;
  textures: Pack['textures'];
  sounds?: Pack['sounds'];
  screenshots?: Pack['screenshots'];
  extra?: Pack['extra'];
  publishedAt: number;
  updatedAt: number;
  downloads: number;
  /** считается только при открытии страницы самого пака (/pack/:id), не в списках */
  views: number;
  /** снят с публикации модератором — не показывается нигде, пока админ не вернёт */
  blocked?: boolean;
  /** считается при выдаче списка */
  rating?: Rating;
  /** оценка текущего пользователя */
  mine?: number;
}

interface PackRow {
  id: string; owner_id: string; name: string; description: string; version: string;
  icon: string | null; textures: Pack['textures']; sounds: Pack['sounds'] | null;
  screenshots: Screenshot[] | null; extra: Pack['extra'] | null;
  hidden: boolean; locked: boolean; blocked: boolean; origin: Pack['origin'] | null;
  views: number; downloads: number; created_at: number; updated_at: number; published_at: number | null;
}

/** Отпечаток содержимого пака (пиксели текстур + pack.png) — чтобы понять, меняли ли копию */
export function fingerprint(p: Pick<Pack, 'textures' | 'icon'>): string {
  let h = 0x811c9dc5;
  const feed = (s: string) => { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } };
  feed(p.icon ?? '');
  for (const path of Object.keys(p.textures).sort()) { const tx = p.textures[path]; feed(path); feed(tx.px ?? tx.data); }
  return (h >>> 0).toString(16) + ':' + Object.keys(p.textures).length;
}

/** Первый одобренный модератором скриншот — показывается в публичной галерее вместо автогенерации */
export function previewShot(g: Pick<GalleryPack, 'screenshots'>): string | null {
  return g.screenshots?.find((s) => s.status === 'approved')?.data ?? null;
}

/** То же решение, что isVisible()/publishBlock() в packs.ts, но по сырой строке из БД (без типа Pack) */
function dbVisible(row: PackRow): boolean {
  if (row.locked) return false;
  if (!Object.keys(row.textures ?? {}).length) return false;
  if (row.origin && fingerprint({ textures: row.textures, icon: row.icon ?? undefined }) === row.origin.hash) return false;
  return true;
}

async function authorsFor(ownerIds: string[]): Promise<Record<string, { name: string; avatar?: string }>> {
  if (!ownerIds.length) return {};
  // security definer RPC, а не select из view — читает профили в обход RLS,
  // иначе чужие id (не свой и не админский) возвращались бы пустыми
  const { data } = await supabase.rpc('get_public_profiles', { p_ids: ownerIds });
  const map: Record<string, { name: string; avatar?: string }> = {};
  for (const r of (data ?? []) as { id: string; name: string; avatar: string | null }[]) map[r.id] = { name: r.name, avatar: r.avatar ?? undefined };
  return map;
}

async function ratingsFor(packIds: string[], userId?: string): Promise<Record<string, Rating & { mine?: number }>> {
  if (!packIds.length) return {};
  const { data } = await supabase.from('ratings').select('pack_id,user_id,stars').in('pack_id', packIds);
  const acc: Record<string, { sum: number; count: number; mine?: number }> = {};
  for (const r of (data ?? []) as { pack_id: string; user_id: string; stars: number }[]) {
    acc[r.pack_id] ??= { sum: 0, count: 0 };
    acc[r.pack_id].sum += r.stars;
    acc[r.pack_id].count++;
    if (userId && r.user_id === userId) acc[r.pack_id].mine = r.stars;
  }
  const out: Record<string, Rating & { mine?: number }> = {};
  for (const [id, v] of Object.entries(acc)) out[id] = { avg: v.count ? v.sum / v.count : 0, count: v.count, mine: v.mine };
  return out;
}

function toGallery(row: PackRow, authors: Record<string, { name: string; avatar?: string }>, ratings: Record<string, Rating & { mine?: number }>): GalleryPack {
  const a = authors[row.owner_id] ?? { name: '?', avatar: undefined };
  const r = ratings[row.id];
  return {
    id: row.id, ownerId: row.owner_id, author: a.name, authorAvatar: a.avatar,
    name: row.name, description: row.description, version: row.version, icon: row.icon ?? undefined,
    textures: row.textures ?? {}, sounds: row.sounds ?? undefined, screenshots: row.screenshots ?? undefined, extra: row.extra ?? undefined,
    publishedAt: row.published_at ?? row.created_at, updatedAt: row.updated_at,
    downloads: row.downloads, views: row.views ?? 0, blocked: row.blocked,
    rating: r ? { avg: r.avg, count: r.count } : { avg: 0, count: 0 }, mine: r?.mine,
  };
}

async function listVisible(userId?: string): Promise<GalleryPack[]> {
  const { data } = await supabase.from('packs').select('*').eq('hidden', false).eq('blocked', false);
  const rows = ((data ?? []) as PackRow[]).filter(dbVisible);
  const [authors, ratings] = await Promise.all([
    authorsFor([...new Set(rows.map((r) => r.owner_id))]),
    ratingsFor(rows.map((r) => r.id), userId),
  ]);
  return rows.map((r) => toGallery(r, authors, ratings));
}

export const galleryApi = {
  async list(userId?: string): Promise<GalleryPack[]> { return listVisible(userId); },
  async byOwner(ownerId: string, userId?: string): Promise<GalleryPack[]> {
    return (await listVisible(userId)).filter((g) => g.ownerId === ownerId);
  },
  async get(id: string, userId?: string): Promise<GalleryPack | null> {
    const { data } = await supabase.from('packs').select('*').eq('id', id).maybeSingle<PackRow>();
    if (!data || data.blocked || !dbVisible(data)) return null;
    const [authors, ratings] = await Promise.all([authorsFor([data.owner_id]), ratingsFor([id], userId)]);
    return toGallery(data, authors, ratings);
  },
  /** Есть ли в галерее такой же пак другого автора (защита от перезаливки чужих паков) */
  async isCopyOfOthers(ownerId: string, p: Pick<Pack, 'textures' | 'icon'>) {
    const hash = fingerprint(p);
    const { data } = await supabase.from('packs').select('owner_id,textures,icon').eq('hidden', false).eq('blocked', false);
    return ((data ?? []) as { owner_id: string; textures: Pack['textures']; icon: string | null }[])
      .some((g) => g.owner_id !== ownerId && fingerprint({ textures: g.textures, icon: g.icon ?? undefined }) === hash);
  },
  async countDownload(id: string) { await supabase.rpc('increment_downloads', { p_id: id }); },
  /** Вызывается со страницы /pack/:id — просмотры карточек и сетки не считаются */
  async countView(id: string) { await supabase.rpc('increment_views', { p_id: id }); },
  /** Оценка 1–5. Свой пак оценить нельзя (проверяется RLS-политикой на сервере); повторная оценка заменяет прежнюю, 0 — убрать */
  async rate(packId: string, userId: string, stars: number) {
    if (!Number.isInteger(stars) || stars < 0 || stars > 5) throw new Error('bad-rating');
    if (stars === 0) {
      const { error } = await supabase.from('ratings').delete().eq('pack_id', packId).eq('user_id', userId);
      if (error) throw new Error('forbidden');
    } else {
      const { error } = await supabase.from('ratings').upsert(
        { pack_id: packId, user_id: userId, stars, created_at: Date.now() }, { onConflict: 'pack_id,user_id' },
      );
      if (error) throw new Error('forbidden');
    }
  },

  /* ---------- Модерация (вызывается только из админ-панели; сервер ещё раз проверяет is_admin()) ---------- */
  /** Паки, снятые с публикации — для списка в админ-панели (с названием и автором) */
  async blocked(): Promise<GalleryPack[]> {
    const { data } = await supabase.from('packs').select('*').eq('blocked', true);
    const rows = (data ?? []) as PackRow[];
    const authors = await authorsFor([...new Set(rows.map((r) => r.owner_id))]);
    return rows.map((r) => toGallery(r, authors, {}));
  },
  async block(id: string) { await supabase.rpc('admin_set_pack_blocked', { p_pack_id: id, p_blocked: true }); },
  async unblock(id: string) { await supabase.rpc('admin_set_pack_blocked', { p_pack_id: id, p_blocked: false }); },
  /** Скриншоты, ждущие проверки — для вкладки модерации */
  async pendingScreenshots(): Promise<{ pack: GalleryPack; shot: Screenshot }[]> {
    const { data } = await supabase.from('packs').select('*');
    const rows = (data ?? []) as PackRow[];
    const authors = await authorsFor([...new Set(rows.map((r) => r.owner_id))]);
    const out: { pack: GalleryPack; shot: Screenshot }[] = [];
    for (const row of rows) for (const shot of row.screenshots ?? []) if (shot.status === 'pending') out.push({ pack: toGallery(row, authors, {}), shot });
    return out;
  },
  /** Решение модератора по скриншоту: approved — виден всем, rejected — скрыт из галереи навсегда */
  async reviewScreenshot(packId: string, shotId: string, status: 'approved' | 'rejected') {
    await supabase.rpc('admin_review_screenshot', { p_pack_id: packId, p_shot_id: shotId, p_status: status });
  },
  /** Удаление аккаунта: на сервере каскад (profiles → packs/ratings/follows) уже снёс всё — оставлено для совместимости вызова */
  async removeUser(_userId: string) {},
};
