import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Eye, Lock, BookmarkPlus, BookmarkCheck, Images, ImageOff, Loader2 } from 'lucide-react';
import { AuthModal } from './AuthModal';
import { UpgradeModal } from './UpgradeModal';
import { Avatar } from './Avatar';
import { toast } from './Toast';
import { RatingChip } from './Stars';
import { useAuth } from '../lib/auth';
import { galleryApi, GalleryPack, previewShot } from '../lib/gallery';
import { exportPack, Pack, usePacks } from '../lib/packs';
import { useT } from '../i18n';
import '../pages/Profile.css';
import '../pages/Gallery.css';

/** Запись галереи в виде пака — для превью и экспорта */
export const asPack = (g: GalleryPack): Pack => ({
  id: g.id, ownerId: g.ownerId, name: g.name, description: g.description, version: g.version, icon: g.icon,
  textures: g.textures, sounds: g.sounds, extra: g.extra, createdAt: g.publishedAt, updatedAt: g.updatedAt,
});

/**
 * Публичное превью пака: одобренный модератором скриншот автора вместо автогенерации.
 * Пока скриншота нет или он ждёт/не прошёл проверку — заглушка (не сам мозаичный рендер паков).
 */
export function GalleryThumb({ g, size = 'card' }: { g: GalleryPack; size?: 'card' | 'sm' }) {
  const t = useT();
  const shot = previewShot(g);
  return (
    <div className={`pack-thumb checker pack-thumb-${size}`}>
      {shot
        ? <img src={shot} alt="" className="pack-thumb-shot" draggable={false} />
        : <div className="pack-thumb-empty pack-thumb-noshot"><ImageOff size={size === 'sm' ? 28 : 40} /><span>{t('gallery.noPreview')}</span></div>}
    </div>
  );
}

/** Заглушка карточек на время первой загрузки (нет ни кэша, ни ответа сервера) — чтобы
 *  не выглядело так, будто список пуст, пока он на самом деле просто грузится 5-6 секунд */
export function PackCardSkeletons({ n = 6 }: { n?: number }) {
  return (
    <div className="packs-grid">
      {Array.from({ length: n }, (_, i) => <div key={i} className="pack-card notch pack-card-skeleton" />)}
    </div>
  );
}

interface Props {
  items: GalleryPack[] | null;
  /** перезагрузить список (после скачивания/сохранения) */
  reload(): void;
  showAuthor?: boolean;
  empty?: React.ReactNode;
}

/**
 * Сетка паков галереи: просмотр открывает отдельную страницу пака (там же считаются просмотры
 * и ставятся оценки), а здесь — только скачивание (Pro) и сохранение в библиотеку (Pro).
 */
export function GalleryGrid({ items, reload, showAuthor = true, empty }: Props) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const navigate = useNavigate();
  const myPacks = usePacks((s) => s.packs);
  const [auth, setAuth] = useState(false);
  const [upgrade, setUpgrade] = useState<string | null>(null);
  // id паков, для которых сейчас летит запрос — защита от повторных кликов,
  // пока скачивание/сохранение ещё не завершилось (см. дубли паков из EditorStart)
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const setPackBusy = (id: string, v: boolean) => setBusy((s) => {
    const n = new Set(s);
    if (v) n.add(id); else n.delete(id);
    return n;
  });

  // страница доступна и без входа — свою библиотеку подгружаем сами
  useEffect(() => { if (user) usePacks.getState().load(user.id); }, [user]);
  const inLib = (g: GalleryPack) => myPacks.some((p) => p.origin?.id === g.id);
  const own = (g: GalleryPack) => g.ownerId === user?.id;
  const canDownload = (g: GalleryPack) => !!user && (user.plan === 'pro' || own(g));

  function needLogin() { toast(t('gallery.needLogin'), 'info'); setAuth(true); }

  async function download(g: GalleryPack) {
    if (!user) return needLogin();
    if (!canDownload(g)) return setUpgrade(t('gallery.needPro'));
    if (busy.has(g.id)) return;
    setPackBusy(g.id, true);
    try {
      if (await exportPack(asPack(g), t('gallery.download'))) {
        await galleryApi.countDownload(g.id);
        reload();
        toast(t('gallery.downloaded', { name: g.name }));
      }
    } finally { setPackBusy(g.id, false); }
  }

  async function save(g: GalleryPack) {
    if (!user) return needLogin();
    if (user.plan !== 'pro') return setUpgrade(t('gallery.saveNeedPro'));
    if (inLib(g)) { toast(t('gallery.already'), 'info'); return; }
    if (busy.has(g.id)) return;
    setPackBusy(g.id, true);
    try {
      const { locked } = await usePacks.getState().saveFromGallery(g);
      toast(locked ? t('gallery.savedLocked') : t('gallery.savedLib', { name: g.name }), locked ? 'info' : 'ok');
    } finally { setPackBusy(g.id, false); }
  }

  if (items === null) return <PackCardSkeletons />;
  if (items.length === 0) {
    return <div className="packs-empty panel notch"><Images />{empty}</div>;
  }

  return (
    <>
      <motion.div layout className="packs-grid">
        <AnimatePresence mode="popLayout">
          {(items ?? []).map((g, i) => {
            const n = Object.keys(g.textures).length;
            return (
              <motion.article key={g.id} layout className="pack-card notch"
                initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.92 }}
                transition={{ delay: Math.min(i, 10) * 0.04, type: 'spring', stiffness: 360, damping: 30 }}>
                <button className="pack-card-thumb" onClick={() => navigate(`/pack/${g.id}`)} aria-label={t('gallery.view')}>
                  <GalleryThumb g={g} />
                </button>
                <div className="pack-card-body">
                  <h3 className="h-pixel" title={g.name}>{g.name || t('common.untitled')}</h3>
                  {showAuthor && (
                    <Link to={`/u/${g.ownerId}`} className="gal-author">
                      <Avatar user={{ id: g.ownerId, name: g.author, avatar: g.authorAvatar }} size={20} />
                      {own(g) ? t('gallery.you') : t('gallery.by', { name: g.author })}
                    </Link>
                  )}
                  <div className="pack-card-meta">
                    <RatingChip avg={g.rating?.avg ?? 0} count={g.rating?.count ?? 0} />
                    <span className="chip">Java {g.version}</span>
                    <span className="chip">{t.p('plural.textures', n)}</span>
                    <span className="chip" title={t.p('plural.downloads', g.downloads)}><Download /> {g.downloads}</span>
                  </div>
                </div>
                <div className="pack-card-actions">
                  <button className={`btn btn-sm pack-card-main ${canDownload(g) ? 'btn-primary' : 'btn-gold'}`} disabled={busy.has(g.id)} onClick={() => download(g)}>
                    {busy.has(g.id) ? <Loader2 className="spin" /> : canDownload(g) ? <Download /> : <Lock />} {t('gallery.download')}
                  </button>
                  <button className="btn btn-ghost btn-icon btn-sm" title={t('gallery.view')} aria-label={t('gallery.view')} onClick={() => navigate(`/pack/${g.id}`)}><Eye /></button>
                  {!own(g) && (
                    <button className={`btn btn-icon btn-sm ${inLib(g) ? 'btn-lapis' : 'btn-ghost'}`} aria-pressed={inLib(g)} disabled={busy.has(g.id)}
                      title={inLib(g) ? t('gallery.inLib') : t('gallery.save')} aria-label={inLib(g) ? t('gallery.inLib') : t('gallery.save')}
                      onClick={() => save(g)}>
                      {busy.has(g.id) ? <Loader2 className="spin" /> : inLib(g) ? <BookmarkCheck /> : <BookmarkPlus />}
                    </button>
                  )}
                </div>
              </motion.article>
            );
          })}
        </AnimatePresence>
      </motion.div>

      <AuthModal open={auth} mode="login" onClose={() => setAuth(false)} onDone={() => {
        setAuth(false);
        toast(t('auth.welcome', { name: useAuth.getState().user?.name ?? '' }));
        reload();
      }} />
      <UpgradeModal open={upgrade !== null} reason={upgrade ?? undefined} onClose={() => setUpgrade(null)} />
    </>
  );
}
