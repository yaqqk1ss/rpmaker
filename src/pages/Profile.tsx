import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Camera, Check, Copy, Crown, Download, Pencil, Plus, Search, Trash2, Layers, Clock, PackageOpen, X, Globe2, CalendarClock, Lock, LockOpen, EyeOff, ExternalLink,
  Settings2, Handshake, Combine,
} from 'lucide-react';
import { MergeModal } from '../components/MergeModal';
import { PartnerPanel } from '../components/PartnerPanel';
import { PixelsPanel } from '../components/PixelsPanel';
import { PxCoin } from '../components/PxCoin';
import { AppHeader } from '../components/AppHeader';
import { Avatar } from '../components/Avatar';
import { UserBadge } from '../components/Cosmetics';
import { PackThumb } from '../components/PackThumb';
import { PackCardSkeletons } from '../components/GalleryGrid';
import { Modal } from '../components/Modal';
import { RefreshButton } from '../components/RefreshButton';
import { UpgradeModal } from '../components/UpgradeModal';
import { LimitModal } from '../components/LimitModal';
import { AccountSettings } from '../components/AccountSettings';
import { AppFooter } from '../components/Legal';
import { toast } from '../components/Toast';
import { AuthError, canCreate, createdToday, DAILY_LIMIT, NICK_MAX, NICK_MIN, PRO_PRICE, useAuth } from '../lib/auth';
import { manageSubscription, SubscriptionState } from '../lib/paddle';
import { SubscriptionModal, subscriptionLine } from '../components/SubscriptionModal';
import { exportPack, isVisible, Pack, usePacks } from '../lib/packs';
import { useWebGate, webPackLimitReached } from '../lib/webGate';
import { fmtPx, usePx } from '../lib/pixels';
import { cmpVersion } from '../lib/versions';
import { scaleDataURL } from '../lib/textures';
import { ago, useT } from '../i18n';
import './Profile.css';
import './Gallery.css';

type Sort = 'recent' | 'name' | 'textures' | 'version';

export function Profile() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const updateUser = useAuth((s) => s.update);
  const { packs, loaded, remove, duplicate, unlock } = usePacks();
  const navigate = useNavigate();

  const [q, setQ] = useState('');
  const [ver, setVer] = useState('all');
  const [sort, setSort] = useState<Sort>('recent');
  const [onlyIcon, setOnlyIcon] = useState(false);
  const [onlyPublic, setOnlyPublic] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(user.name);
  const [confirmDel, setConfirmDel] = useState<Pack | null>(null);
  const [upgrade, setUpgrade] = useState<string | null>(null);
  const [limitOpen, setLimitOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);
  const [subState, setSubState] = useState<SubscriptionState | null>(null);
  const [subFailed, setSubFailed] = useState(false);
  const [tab, setTab] = useState<'packs' | 'pixels' | 'partner'>('packs');
  const wallet = usePx((s) => s.wallet);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadSub = useCallback(async () => {
    setSubFailed(false);
    try { setSubState(await manageSubscription('info')); } catch { setSubFailed(true); }
  }, []);
  useEffect(() => {
    if (user.plan === 'pro' && !user.pxProUntil) loadSub();
  }, [user.id, user.plan, user.pxProUntil, loadSub]);
  useEffect(() => { usePx.getState().refresh().catch(() => {}); }, [user.id]);
  const canManage = user.plan === 'pro' && !user.pxProUntil && (!user.partner || !!subState?.subscription);

  const versions = useMemo(() => Array.from(new Set(packs.map((p) => p.version))).sort((a, b) => cmpVersion(b, a)), [packs]);
  const totalTextures = packs.reduce((n, p) => n + Object.keys(p.textures).length, 0);
  const used = createdToday(user.id);
  const limit = DAILY_LIMIT[user.plan];
  const isLive = isVisible;
  const mergeable = useMemo(() => packs.filter((p) => !p.locked), [packs]);

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return packs
      .filter((p) => ver === 'all' || p.version === ver)
      .filter((p) => !onlyIcon || !!p.icon)
      .filter((p) => !onlyPublic || isLive(p))
      .filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.description.toLowerCase().includes(needle))
      .sort((a, b) =>
        sort === 'name' ? a.name.localeCompare(b.name, t.locale)
          : sort === 'textures' ? Object.keys(b.textures).length - Object.keys(a.textures).length
            : sort === 'version' ? cmpVersion(b.version, a.version)
              : b.updatedAt - a.updatedAt);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packs, q, ver, sort, onlyIcon, onlyPublic, t.locale, user.plan]);

  const newPack = () => (canCreate(user) ? navigate('/editor') : setLimitOpen(true));
  const openMerge = () => {
    if (!canCreate(user)) setLimitOpen(true);
    else if (webPackLimitReached(user.plan, packs.length)) useWebGate.getState().show();
    else setMergeOpen(true);
  };
  const openPack = (p: Pack) => (p.locked ? toast(t('editor.locked'), 'info') : navigate(`/editor/${p.id}`));
  async function onUnlock(p: Pack) {
    if (!(await unlock(p.id))) { setLimitOpen(true); return; }
    toast(t('profile.unlocked'));
  }

  async function onAvatar(file?: File) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > 10 * 1024 * 1024) { toast(t('profile.avatarBad'), 'err'); return; }
    try {
      const url = await new Promise<string>((r, j) => { const fr = new FileReader(); fr.onload = () => r(fr.result as string); fr.onerror = j; fr.readAsDataURL(file); });
      await updateUser({ avatar: await scaleDataURL(url, 160) });
      toast(t('profile.avatarUpdated'));
    } catch { toast(t('profile.avatarBad'), 'err'); }
  }

  async function saveName() {
    const n = nameDraft.trim();
    if (n === user.name) { setEditingName(false); return; }
    try {
      await updateUser({ name: n });
      toast(t('profile.nameSaved'));
      setEditingName(false);
    } catch (ex) {
      const code = ex instanceof AuthError ? ex.code : 'generic';
      toast(t(`auth.errors.${code}`, { min: NICK_MIN, max: NICK_MAX }), 'err');
    }
  }

  async function download(p: Pack) {
    if (await exportPack(p)) toast(t('profile.saved', { name: p.name }));
  }

  const lastEdit = packs.length ? Math.max(...packs.map((p) => p.updatedAt)) : 0;

  return (
    <div className="profile-page">
      <AppHeader />
      <div className="profile-wrap">
        <motion.section className="profile-card panel notch" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
          <button className="avatar-edit" onClick={() => fileRef.current?.click()} aria-label={t('profile.changeAvatar')}>
            <Avatar user={user} size={104} />
            <span className="avatar-edit-ov"><Camera /></span>
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => onAvatar(e.target.files?.[0])} />

          <div className="profile-id">
            {editingName ? (
              <div className="name-edit">
                <input className="input" value={nameDraft} autoFocus maxLength={NICK_MAX} aria-label={t('profile.name')}
                  onChange={(e) => setNameDraft(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') { setNameDraft(user.name); setEditingName(false); } }} />
                <button className="btn btn-primary btn-icon btn-sm" onClick={saveName} aria-label={t('common.save')}><Check /></button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => { setNameDraft(user.name); setEditingName(false); }} aria-label={t('common.cancel')}><X /></button>
              </div>
            ) : (
              <h1 className="h-pixel">
                {user.name}<UserBadge id={user.badge} size={26} />
                <button className="icon-link" onClick={() => setEditingName(true)} aria-label={t('profile.changeName')}><Pencil /></button>
              </h1>
            )}
            <p className="faint">
              {user.email} · {t('profile.memberSince', { date: new Date(user.createdAt).toLocaleDateString(t.locale) })} ·{' '}
              <Link to={`/u/${user.id}`} className="inline-link"><ExternalLink className="inline-ico" /> {t('profile.publicPage')}</Link>
            </p>
            <div className="profile-plan">
              {user.partner
                ? <span className="chip chip-gold"><Handshake /> {t('profile.planPartner')}</span>
                : user.plan === 'pro'
                  ? <span className="chip chip-gold"><Crown /> {user.pxProUntil ? t('px.shop.have', { date: new Date(user.pxProUntil).toLocaleDateString(t.locale) }) : t('profile.planPro')}</span>
                  : <span className="chip">{t('profile.planFree')}</span>}
              {wallet && (
                <button className="chip chip-gold px-chip" onClick={() => setTab('pixels')} title={t('px.title')}>
                  <PxCoin size={14} /> {fmtPx(wallet.balance, t.locale)}
                </button>
              )}
              {canManage && (
                <button className="btn btn-ghost btn-sm" onClick={() => { setSubOpen(true); loadSub(); }}>
                  <Settings2 /> {t('profile.manageSubscription')}
                </button>
              )}
              <div className="limit" title={t('limits.today', { used, max: limit })}>
                {Array.from({ length: limit }, (_, i) => <i key={i} className={i < used ? 'on' : ''} />)}
              </div>
              <span className="faint"><CalendarClock className="inline-ico" /> {t('limits.today', { used: Math.min(used, limit), max: limit })}</span>
            </div>
            {canManage && subState?.subscription && <p className="faint profile-renew">{subscriptionLine(t, subState)}</p>}
          </div>

          <ul className="profile-stats">
            <li><PackageOpen /><b className="h-pixel">{packs.length}</b><span>{t.p('plural.packsWord', packs.length)}</span></li>
            <li><Layers /><b className="h-pixel">{totalTextures}</b><span>{t.p('plural.texturesWord', totalTextures)}</span></li>
            <li><Clock /><b className="h-pixel">{lastEdit ? ago(lastEdit, t) : '—'}</b><span>{t('profile.lastEdit')}</span></li>
          </ul>

          {user.plan === 'free' && (
            <div className="profile-upsell">
              <p><b className="h-pixel">{t('profile.upsellTitle')}</b><br /><span className="muted">{t('profile.upsellPrice', { price: PRO_PRICE })}</span></p>
              <button className="btn btn-gold" onClick={() => setUpgrade('')}><Crown /> {t('nav.buyPro')}</button>
            </div>
          )}
        </motion.section>

        <div className="admin-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'packs'} className={`btn btn-sm ${tab === 'packs' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('packs')}>{t('profile.title')}</button>
          <button role="tab" aria-selected={tab === 'pixels'} className={`btn btn-sm ${tab === 'pixels' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('pixels')}><PxCoin size={14} /> {t('px.tab')}</button>
          {user.partner && <button role="tab" aria-selected={tab === 'partner'} className={`btn btn-sm ${tab === 'partner' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('partner')}><Handshake /> {t('partner.tab')}</button>}
        </div>

        {user.partner && tab === 'partner' ? <PartnerPanel /> : tab === 'pixels' ? <PixelsPanel /> : (<>
        <div className="packs-head">
          <h2 className="h-pixel">{t('profile.title')}</h2>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RefreshButton onRefresh={() => Promise.all([usePacks.getState().refresh(), updateUser({})])} />
            <button className="btn btn-ghost" onClick={openMerge} disabled={mergeable.length < 2} title={mergeable.length < 2 ? t('merge.empty') : t('merge.tip')}>
              <Combine /> {t('merge.button')}
            </button>
            <button className="btn btn-primary" onClick={newPack}><Plus /> {t('profile.newPack')}</button>
          </span>
        </div>

        <div className="packs-toolbar">
          <div className="input-icon packs-search">
            <Search />
            <input className="input" placeholder={t('profile.searchPh')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('profile.searchPh')} />
          </div>
          <select className="select" value={ver} onChange={(e) => setVer(e.target.value)} aria-label={t('estart.version')}>
            <option value="all">{t('profile.allVersions')}</option>
            {versions.map((v) => <option key={v} value={v}>Java {v}</option>)}
          </select>
          <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="sort">
            <option value="recent">{t('profile.sortRecent')}</option>
            <option value="name">{t('profile.sortName')}</option>
            <option value="textures">{t('profile.sortTextures')}</option>
            <option value="version">{t('profile.sortVersion')}</option>
          </select>
          <button className={`btn btn-sm ${onlyIcon ? 'btn-lapis' : 'btn-ghost'}`} aria-pressed={onlyIcon} onClick={() => setOnlyIcon(!onlyIcon)}>
            {t('profile.withIcon')}
          </button>
          <button className={`btn btn-sm ${onlyPublic ? 'btn-lapis' : 'btn-ghost'}`} aria-pressed={onlyPublic} onClick={() => setOnlyPublic(!onlyPublic)}>
            <Globe2 /> {t('profile.publicOnly')}
          </button>
        </div>

        {!loaded && packs.length === 0 ? (
          <PackCardSkeletons />
        ) : loaded && packs.length === 0 ? (
          <motion.div className="packs-empty panel notch" initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}>
            <PackageOpen />
            <h3 className="h-pixel">{t('profile.emptyTitle')}</h3>
            <p className="muted">{t('profile.emptyText')}</p>
            <button className="btn btn-primary btn-lg" onClick={newPack}><Plus /> {t('profile.createPack')}</button>
          </motion.div>
        ) : (
          <motion.div layout className="packs-grid">
            <AnimatePresence mode="popLayout">
              {list.map((p, i) => {
                const n = Object.keys(p.textures).length;
                return (
                  <motion.article key={p.id} layout className="pack-card notch"
                    initial={{ opacity: 0, y: 20, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.15 } }}
                    transition={{ delay: Math.min(i, 10) * 0.04, type: 'spring', stiffness: 360, damping: 30 }}>
                    <button className="pack-card-thumb" onClick={() => openPack(p)} aria-label={t('profile.open', { name: p.name })}>
                      <PackThumb pack={p} />
                      {p.locked
                        ? <span className="pack-card-badge locked" title={t('profile.lockedHint')}><Lock /> {t('profile.locked')}</span>
                        : p.hidden ? <span className="pack-card-badge hidden-badge"><EyeOff /> {t('profile.isHidden')}</span>
                          : isLive(p) && <span className="pack-card-badge"><Globe2 /> {t('profile.isPublic')}</span>}
                    </button>
                    <div className="pack-card-body">
                      <h3 className="h-pixel" title={p.name}>{p.name || t('common.untitled')}</h3>
                      <p className="muted">{p.description || t('common.noDescription')}</p>
                      <div className="pack-card-meta">
                        <span className="chip">Java {p.version}</span>
                        <span className="chip">{t.p('plural.textures', n)}</span>
                        {p.origin && <span className="chip chip-origin" title={p.origin.name}>{t('profile.copyOf', { author: p.origin.author })}</span>}
                      </div>
                      <span className="faint pack-card-time">{t('profile.edited', { time: ago(p.updatedAt, t) })}</span>
                    </div>
                    <div className="pack-card-actions">
                      {p.locked
                        ? <button className="btn btn-gold btn-sm pack-card-main" title={t('profile.lockedHint')} onClick={() => onUnlock(p)}><LockOpen /> {t('profile.unlock')}</button>
                        : <button className="btn btn-primary btn-sm pack-card-main" onClick={() => navigate(`/editor/${p.id}`)}><Pencil /> {t('common.edit')}</button>}
                      <button className="btn btn-ghost btn-icon btn-sm" title={t('common.download')} aria-label={t('common.download')} onClick={() => download(p)}><Download /></button>
                      <button className="btn btn-ghost btn-icon btn-sm" title={t('common.duplicate')} aria-label={t('common.duplicate')} disabled={p.locked}
                        onClick={async () => {
                          if (!canCreate(user)) return setLimitOpen(true);
                          try { await duplicate(p.id); toast(t('profile.copied')); }
                          catch (ex) { if ((ex as Error).message !== 'web_limit') setLimitOpen(true); }
                        }}><Copy /></button>
                      <button className="btn btn-ghost btn-icon btn-sm danger-hover" title={t('common.delete')} aria-label={t('common.delete')} onClick={() => setConfirmDel(p)}><Trash2 /></button>
                    </div>
                  </motion.article>
                );
              })}
            </AnimatePresence>
            {list.length === 0 && <p className="muted packs-none">{t('profile.nothing')}</p>}
          </motion.div>
        )}
        </>)}
      </div>

      <div className="profile-wrap">
        <AccountSettings />
        <AppFooter />
      </div>

      <SubscriptionModal open={subOpen} state={subState} failed={subFailed}
        onClose={() => setSubOpen(false)} onChange={setSubState} onReload={loadSub} />

      <Modal open={!!confirmDel} onClose={() => setConfirmDel(null)} title={t('profile.deleteTitle')} width={440}>
        <p className="muted" style={{ marginTop: 0 }}>{t('profile.deleteText', { name: confirmDel?.name ?? '' })}</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 24 }}>
          <button className="btn btn-ghost" onClick={() => setConfirmDel(null)}>{t('common.cancel')}</button>
          <button className="btn btn-danger" onClick={async () => { await remove(confirmDel!.id); toast(t('profile.deleted'), 'info'); setConfirmDel(null); }}>
            <Trash2 /> {t('common.delete')}
          </button>
        </div>
      </Modal>
      <MergeModal open={mergeOpen} packs={mergeable} pro={user.plan === 'pro'} onClose={() => setMergeOpen(false)}
        onNeedPro={() => setUpgrade(t('merge.proHint'))} onLimit={() => { setMergeOpen(false); setLimitOpen(true); }}
        onCreated={() => setMergeOpen(false)} />
      <UpgradeModal open={upgrade !== null} reason={upgrade || undefined} onClose={() => setUpgrade(null)} />
      <LimitModal open={limitOpen} onClose={() => setLimitOpen(false)} />
    </div>
  );
}
