import { useCallback, useEffect, useState } from 'react';
import { get as idbGet, set as idbSet } from 'idb-keyval';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Crown, Download, Eye, Lock, BookmarkPlus, BookmarkCheck, PackageX } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { AuthModal } from '../components/AuthModal';
import { RefreshButton } from '../components/RefreshButton';
import { UpgradeModal } from '../components/UpgradeModal';
import { FollowButton } from '../components/FollowButton';
import { Avatar } from '../components/Avatar';
import { RatingChip, StarInput } from '../components/Stars';
import { toast } from '../components/Toast';
import { AppFooter } from '../components/Legal';
import { Lightbox } from '../components/Lightbox';
import { useAuth } from '../lib/auth';
import { galleryApi, GalleryPack, previewShot } from '../lib/gallery';
import { asPack, GalleryThumb } from '../components/GalleryGrid';
import { exportPack, usePacks } from '../lib/packs';
import { prettyName } from '../lib/textures';
import { ago, useT } from '../i18n';
import './Profile.css';
import './Gallery.css';

const seenKey = (id: string) => `rpm.viewed.${id}`;
/** Кэш страницы пака (IndexedDB) — показать данные мгновенно, пока грузится свежая версия */
const packCacheKey = (id: string) => `rpm.pack.cache.${id}`;

/** Страница самого пака — отдельная ссылка на него (её можно будет отправить другому игроку) */
export function PackView() {
  const t = useT();
  const { id } = useParams();
  const navigate = useNavigate();
  const user = useAuth((s) => s.user);
  const myPacks = usePacks((s) => s.packs);
  const [pack, setPack] = useState<GalleryPack | null | undefined>(undefined);
  const [auth, setAuth] = useState(false);
  const [upgrade, setUpgrade] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return Promise.resolve();
    return galleryApi.get(id, useAuth.getState().user?.id).then((fresh) => {
      setPack(fresh);
      idbSet(packCacheKey(id), fresh).catch(() => {});
    });
  }, [id]);
  useEffect(() => {
    if (!id) return;
    setPack(undefined);
    // закэшированные данные показываем сразу — но не позже свежих, если те успели раньше
    let freshLoaded = false;
    idbGet<GalleryPack | null>(packCacheKey(id)).then((cached) => { if (cached !== undefined && !freshLoaded) setPack(cached); }).catch(() => {});
    galleryApi.get(id, useAuth.getState().user?.id).then((fresh) => {
      freshLoaded = true;
      setPack(fresh);
      idbSet(packCacheKey(id), fresh).catch(() => {});
    });
  }, [id]);
  useEffect(() => { if (user) usePacks.getState().load(user.id); }, [user]);

  // просмотр страницы пака считается один раз за сессию приложения
  useEffect(() => {
    if (!id || !pack) return;
    if (sessionStorage.getItem(seenKey(id))) return;
    sessionStorage.setItem(seenKey(id), '1');
    galleryApi.countView(id);
  }, [id, pack]);

  if (!id) return null;
  const inLib = myPacks.some((p) => p.origin?.id === id);
  const own = pack?.ownerId === user?.id;
  const canDownload = !!user && !!pack && (user.plan === 'pro' || own);

  function needLogin() { toast(t('gallery.needLogin'), 'info'); setAuth(true); }

  async function download() {
    if (!pack) return;
    if (!user) return needLogin();
    if (!canDownload) return setUpgrade(t('gallery.needPro'));
    if (await exportPack(asPack(pack), t('gallery.download'))) {
      toast(t('gallery.downloaded', { name: pack.name }));
      // счётчик скачиваний — не ждём его, файл уже сохранён, тост уже показан
      setPack((p) => (p ? { ...p, downloads: p.downloads + 1 } : p));
      galleryApi.countDownload(pack.id).then(load);
    }
  }
  async function save() {
    if (!pack) return;
    if (!user) return needLogin();
    if (user.plan !== 'pro') return setUpgrade(t('gallery.saveNeedPro'));
    if (inLib) { toast(t('gallery.already'), 'info'); return; }
    const { locked } = await usePacks.getState().saveFromGallery(pack);
    toast(locked ? t('gallery.savedLocked') : t('gallery.savedLib', { name: pack.name }), locked ? 'info' : 'ok');
  }
  async function rate(stars: number) {
    if (!pack) return;
    if (!user) return needLogin();
    const prev = pack;
    // звёзды и средний балл — сразу на экране, не дожидаясь ответа сервера (иначе пока идёт
    // запрос — а запросы к БД у нас не быстрые — кажется, что клик не сработал секунд 5)
    const { avg, count } = prev.rating ?? { avg: 0, count: 0 };
    const wasMine = prev.mine ?? 0;
    const nextCount = count + (wasMine ? -1 : 0) + (stars ? 1 : 0);
    const nextAvg = nextCount ? (avg * count - wasMine + stars) / nextCount : 0;
    setPack({ ...prev, rating: { avg: nextAvg, count: nextCount }, mine: stars || undefined });
    try {
      await galleryApi.rate(pack.id, user.id, stars);
      toast(stars ? t('rating.thanks') : t('rating.removed'));
      load(); // тихо подтянуть точные цифры в фоне — кто-то ещё мог оценить тем временем
    } catch {
      setPack(prev); // сервер отклонил (например, свой пак) — откатываем превью
      toast(t('rating.ownPack'), 'err');
    }
  }

  return (
    <div>
      <AppHeader onLogin={() => setAuth(true)} />
      <div className="profile-wrap pack-view-wrap">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-ghost btn-sm" onClick={() => navigate('/gallery')}><ArrowLeft /> {t('packPage.back')}</button>
          <RefreshButton onRefresh={load} />
        </div>

        {pack === undefined ? null : pack === null ? (
          <div className="packs-empty panel notch" style={{ marginTop: 20 }}>
            <PackageX />
            <h3 className="h-pixel">{t('packPage.notFound')}</h3>
            <p className="muted">{t('packPage.notFoundText')}</p>
          </div>
        ) : (
          <div className="gal-view pack-view-card panel notch">
            <div className="gal-view-head">
              {previewShot(pack) ? (
                <button type="button" className="gal-view-thumb-open" onClick={() => setLightbox(previewShot(pack))} aria-label={t('admin.viewFull')}>
                  <GalleryThumb g={pack} size="sm" />
                </button>
              ) : <GalleryThumb g={pack} size="sm" />}
              <div>
                <h1 className="h-pixel" style={{ fontSize: 22, margin: '0 0 6px' }}>{pack.name || t('common.untitled')}</h1>
                <p>{pack.description || t('common.noDescription')}</p>
                <span className="gal-meta-line">
                  <Link to={`/u/${pack.ownerId}`} className="gal-author">
                    <Avatar user={{ id: pack.ownerId, name: pack.author, avatar: pack.authorAvatar }} size={20} />
                    {own ? t('gallery.you') : t('gallery.by', { name: pack.author })}
                  </Link>
                  · {t('gallery.published', { time: ago(pack.publishedAt, t) })}
                </span>
                <div className="pack-card-meta">
                  <RatingChip avg={pack.rating?.avg ?? 0} count={pack.rating?.count ?? 0} />
                  <span className="chip">Java {pack.version}</span>
                  <span className="chip">{t.p('plural.textures', Object.keys(pack.textures).length)}</span>
                  <span className="chip"><Download /> {t.p('plural.downloads', pack.downloads)}</span>
                  <span className="chip"><Eye /> {t.p('plural.views', pack.views ?? 0)}</span>
                </div>
                {!own && <div style={{ marginTop: 12 }}><FollowButton targetId={pack.ownerId} onNeedLogin={() => setAuth(true)} /></div>}
              </div>
            </div>

            {!own && (
              <div className="gal-rate">
                <span>{pack.mine ? t('rating.yourScore') : t('rating.rate')}</span>
                <StarInput value={pack.mine} onRate={rate} />
              </div>
            )}

            <h4 className="gal-section-title">{t('gallery.texturesTitle')}</h4>
            <div className="gal-tex">
              {Object.values(pack.textures).map((tx) => (
                <figure key={tx.path} title={tx.path}>
                  <span className="checker"><img src={tx.data} alt="" /></span>
                  <figcaption>{prettyName(tx.path)}</figcaption>
                </figure>
              ))}
            </div>

            <div className="gal-view-foot">
              {!canDownload && <span className="faint"><Crown className="inline-ico" /> {user ? t('gallery.needPro') : t('gallery.needLogin')}</span>}
              {!own && (
                <button className="btn btn-ghost" onClick={save} disabled={inLib}>
                  {inLib ? <BookmarkCheck /> : <BookmarkPlus />} {inLib ? t('gallery.inLib') : t('gallery.save')}
                </button>
              )}
              <button className={`btn ${canDownload ? 'btn-primary' : 'btn-gold'}`} onClick={download}>
                {canDownload ? <Download /> : <Lock />} {t('gallery.download')}
              </button>
            </div>
          </div>
        )}
        <AppFooter />
      </div>

      <AuthModal open={auth} mode="login" onClose={() => setAuth(false)} onDone={() => {
        setAuth(false);
        toast(t('auth.welcome', { name: useAuth.getState().user?.name ?? '' }));
        load();
      }} />
      <UpgradeModal open={upgrade !== null} reason={upgrade ?? undefined} onClose={() => setUpgrade(null)} />
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
