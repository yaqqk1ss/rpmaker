import { useEffect, useState } from 'react';
import { UserCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { followApi } from '../lib/social';
import { toast } from './Toast';
import { useT } from '../i18n';

/** Подписаться на автора. Своя страница — кнопки нет */
export function FollowButton({ targetId, onNeedLogin }: { targetId: string; onNeedLogin(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [following, setFollowing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    if (user && user.id !== targetId) followApi.isFollowing(user.id, targetId).then((v) => alive && setFollowing(v));
    return () => { alive = false; };
  }, [user, targetId]);

  if (user?.id === targetId) return null;

  async function toggle() {
    if (!user) { onNeedLogin(); return; }
    setBusy(true);
    try {
      const now = await followApi.toggle(user.id, targetId);
      setFollowing(now);
      toast(now ? t('follow.started') : t('follow.stopped'));
    } finally { setBusy(false); }
  }

  return (
    <button className={`btn btn-sm ${following ? 'btn-ghost' : 'btn-primary'}`} disabled={busy} onClick={toggle} aria-pressed={following}>
      {following ? <UserCheck /> : <UserPlus />} {following ? t('follow.followingBtn') : t('follow.follow')}
    </button>
  );
}
