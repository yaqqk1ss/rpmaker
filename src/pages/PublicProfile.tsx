import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, Crown, Handshake, PackageX } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { AuthModal } from '../components/AuthModal';
import { RefreshButton } from '../components/RefreshButton';
import { GalleryGrid } from '../components/GalleryGrid';
import { FollowButton } from '../components/FollowButton';
import { Avatar } from '../components/Avatar';
import { UserBadge } from '../components/Cosmetics';
import { AppFooter } from '../components/Legal';
import { toast } from '../components/Toast';
import { authApi, useAuth } from '../lib/auth';
import { galleryApi, GalleryPack } from '../lib/gallery';
import { followApi } from '../lib/social';
import { useT } from '../i18n';
import './Profile.css';
import './Gallery.css';

type Target = Awaited<ReturnType<typeof authApi.publicProfile>>;

export function PublicProfile() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const [target, setTarget] = useState<Target | undefined>(undefined);
  const [items, setItems] = useState<GalleryPack[] | null>(null);
  const [followers, setFollowers] = useState(0);
  const [following, setFollowing] = useState(0);
  const [auth, setAuth] = useState(false);

  const reload = useCallback(() => {
    if (!id) return Promise.resolve();
    return Promise.all([
      galleryApi.byOwner(id, useAuth.getState().user?.id).then(setItems),
      followApi.followerCount(id).then(setFollowers),
      followApi.followingCount(id).then(setFollowing),
    ]);
  }, [id]);

  useEffect(() => { if (id) authApi.publicProfile(id).then(setTarget); }, [id]);
  useEffect(() => { reload(); }, [reload, user?.id]);

  if (!id) return null;

  return (
    <div>
      <AppHeader onLogin={() => setAuth(true)} />
      <div className="profile-wrap">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/gallery')}><ArrowLeft /> {t('pub.back')}</button>
          <RefreshButton onRefresh={() => Promise.all([reload(), id ? authApi.publicProfile(id).then(setTarget) : null])} />
        </div>

        {target === undefined ? null : target === null ? (
          <div className="packs-empty panel notch" style={{ marginTop: 20 }}>
            <PackageX />
            <h3 className="h-pixel">{t('pub.notFound')}</h3>
            <p className="muted">{t('pub.notFoundText')}</p>
          </div>
        ) : (
          <>
            <motion.header className="gal-hero" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
              <Avatar user={target} size={64} />
              <div>
                <h1 className="h-pixel" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {target.name}<UserBadge id={target.badge} size={22} />{' '}
                  {target.partner
                    ? <span className="chip chip-gold"><Handshake /> {t('profile.planPartner')}</span>
                    : target.plan === 'pro' && <Crown className="inline-ico gold" />}
                </h1>
                <p className="muted">
                  {t.p('plural.followers', followers)} · {t.p('plural.following', following)}
                </p>
              </div>
              {user?.id !== target.id && <FollowButton targetId={target.id} onNeedLogin={() => setAuth(true)} />}
            </motion.header>

            <h2 className="h-pixel" style={{ fontSize: 18, margin: '28px 0 12px' }}>{t('pub.packsTitle')}</h2>
            <GalleryGrid items={items} reload={reload} showAuthor={false} empty={<p className="muted">{t('pub.noPacks')}</p>} />
          </>
        )}
        <AppFooter />
      </div>

      <AuthModal open={auth} mode="login" onClose={() => setAuth(false)} onDone={() => {
        setAuth(false);
        toast(t('auth.welcome', { name: useAuth.getState().user?.name ?? '' }));
        reload();
      }} />
    </div>
  );
}
