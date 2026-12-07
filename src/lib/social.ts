import { supabase } from './supabaseClient';

/*
 * Подписки на авторов — таблица public.follows (RLS: читать может любой,
 * писать/удалять — только свою строку, см. server/supabase_schema.sql).
 */

export const followApi = {
  async list(followerId: string): Promise<string[]> {
    const { data } = await supabase.from('follows').select('followee_id').eq('follower_id', followerId);
    return (data ?? []).map((r: { followee_id: string }) => r.followee_id);
  },
  async isFollowing(followerId: string, targetId: string): Promise<boolean> {
    const { data } = await supabase.from('follows').select('follower_id').eq('follower_id', followerId).eq('followee_id', targetId).maybeSingle();
    return !!data;
  },
  /** Переключить подписку. Возвращает новое состояние (true — подписан) */
  async toggle(followerId: string, targetId: string): Promise<boolean> {
    if (followerId === targetId) return false;
    const now = await followApi.isFollowing(followerId, targetId);
    if (now) {
      await supabase.from('follows').delete().eq('follower_id', followerId).eq('followee_id', targetId);
      return false;
    }
    await supabase.from('follows').insert({ follower_id: followerId, followee_id: targetId, created_at: Date.now() });
    return true;
  },
  async followerCount(targetId: string): Promise<number> {
    const { count } = await supabase.from('follows').select('follower_id', { count: 'exact', head: true }).eq('followee_id', targetId);
    return count ?? 0;
  },
  async followingCount(followerId: string): Promise<number> {
    const { count } = await supabase.from('follows').select('followee_id', { count: 'exact', head: true }).eq('follower_id', followerId);
    return count ?? 0;
  },
  /** Удаление аккаунта: на сервере каскад (profiles → follows) уже снёс всё — оставлено для совместимости вызова */
  async removeUser(_userId: string) {},
};
