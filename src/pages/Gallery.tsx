import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Search, Images, UserCheck } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { AuthModal } from '../components/AuthModal';
import { GalleryGrid } from '../components/GalleryGrid';
import { RefreshButton } from '../components/RefreshButton';
import { AppFooter } from '../components/Legal';
import { toast } from '../components/Toast';
import { useAuth } from '../lib/auth';
import { galleryApi, GalleryPack } from '../lib/gallery';
import { followApi } from '../lib/social';
import { cmpVersion } from '../lib/versions';
import { useT } from '../i18n';
import './Profile.css';
import './Gallery.css';

type Sort = 'popular' | 'top' | 'new' | 'name';
/** Кэш списка галереи (IndexedDB) — показать карточки мгновенно, пока грузится свежий список */
const GALLERY_CACHE_KEY = 'rpm.gallery.cache';

/** Публичная галерея: смотреть могут все, скачивать и сохранять к себе — только Pro */
export function Gallery() {
  const t = useT();
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const [items, setItems] = useState<GalleryPack[] | null>(null);
  const [q, setQ] = useState('');
  const [ver, setVer] = useState('all');
  const [sort, setSort] = useState<Sort>('popular');
  const [auth, setAuth] = useState(false);
  const [onlyFollowing, setOnlyFollowing] = useState(false);
  const [following, setFollowing] = useState<Set<string> | null>(null);

  const reload = useCallback(() => (
    galleryApi.list(useAuth.getState().user?.id).then((fresh) => {
      setItems(fresh);
      idbSet(GALLERY_CACHE_KEY, fresh).catch(() => {});
    })
  ), []);
  useEffect(() => {
    // закэшированный список показываем сразу — но не позже свежего, если тот успел раньше
    let freshLoaded = false;
    idbGet<GalleryPack[]>(GALLERY_CACHE_KEY).then((cached) => { if (cached && !freshLoaded) setItems(cached); }).catch(() => {});
    galleryApi.list(useAuth.getState().user?.id).then((fresh) => {
      freshLoaded = true;
      setItems(fresh);
      idbSet(GALLERY_CACHE_KEY, fresh).catch(() => {});
    });
  }, [user?.id]);
  useEffect(() => {
    if (!user) { setFollowing(null); setOnlyFollowing(false); return; }
    followApi.list(user.id).then((ids) => setFollowing(new Set(ids)));
  }, [user]);

  const versions = useMemo(() => Array.from(new Set((items ?? []).map((p) => p.version))).sort((a, b) => cmpVersion(b, a)), [items]);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const score = (g: GalleryPack) => (g.rating?.count ? g.rating.avg : 0);
    return (items ?? [])
      .filter((p) => ver === 'all' || p.version === ver)
      .filter((p) => !onlyFollowing || following?.has(p.ownerId))
      .filter((p) => !needle || [p.name, p.description, p.author].some((s) => s.toLowerCase().includes(needle)))
      .sort((a, b) =>
        sort === 'name' ? a.name.localeCompare(b.name, t.locale)
          : sort === 'new' ? b.publishedAt - a.publishedAt
            : sort === 'top' ? score(b) - score(a) || (b.rating?.count ?? 0) - (a.rating?.count ?? 0)
              : b.downloads - a.downloads || score(b) - score(a) || b.publishedAt - a.publishedAt);
  }, [items, q, ver, sort, onlyFollowing, following, t.locale]);

  return (
    <div>
      <AppHeader onLogin={() => setAuth(true)} />
      <div className="profile-wrap">
        <motion.header className="gal-hero" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }}>
          <span className="gal-ico"><Images /></span>
          <div>
            <h1 className="h-pixel">{t('gallery.title')}</h1>
            <p className="muted">{t('gallery.sub')}</p>
          </div>
        </motion.header>

        <div className="packs-toolbar">
          <div className="input-icon packs-search">
            <Search />
            <input className="input" placeholder={t('gallery.search')} value={q} maxLength={60} onChange={(e) => setQ(e.target.value)} aria-label={t('gallery.search')} />
          </div>
          <select className="select" value={ver} onChange={(e) => setVer(e.target.value)} aria-label={t('estart.version')}>
            <option value="all">{t('profile.allVersions')}</option>
            {versions.map((v) => <option key={v} value={v}>Java {v}</option>)}
          </select>
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t('gallery.sort')}>
            <option value="popular">{t('gallery.sortPopular')}</option>
            <option value="top">{t('gallery.sortTop')}</option>
            <option value="new">{t('gallery.sortNew')}</option>
            <option value="name">{t('gallery.sortName')}</option>
          </select>
          {user && (
            <button className={`btn btn-sm ${onlyFollowing ? 'btn-lapis' : 'btn-ghost'}`} aria-pressed={onlyFollowing}
              onClick={() => setOnlyFollowing(!onlyFollowing)}
            >
              <UserCheck /> {t('gallery.following')}
            </button>
          )}
          <RefreshButton onRefresh={() => Promise.all([
            reload(),
            user ? followApi.list(user.id).then((ids) => setFollowing(new Set(ids))) : null,
          ])} />
        </div>

        {items && items.length > 0 && list.length === 0
          ? <p className="muted packs-none">{onlyFollowing ? t('gallery.nothingFollowing') : t('gallery.nothing')}</p>
          : (
            <GalleryGrid items={items ? list : null} reload={reload} empty={<>
              <p className="muted">{t('gallery.empty')}</p>
              {user && <button className="btn btn-primary" onClick={() => navigate('/editor')}>{t('profile.newPack')}</button>}
            </>} />
          )}

        <AppFooter />
      </div>

      <AuthModal open={auth} mode="login" onClose={() => setAuth(false)} onDone={() => {
        setAuth(false);
        toast(t('auth.welcome', { name: useAuth.getState().user?.name ?? '' }));
      }} />
    </div>
  );
}
