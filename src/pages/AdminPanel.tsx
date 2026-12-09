import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Ban, Check, Copy, Crown, ExternalLink, ShieldCheck, Search, Trash2, X } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { Avatar } from '../components/Avatar';
import { Lightbox } from '../components/Lightbox';
import { toast } from '../components/Toast';
import { authApi, isAdmin, useAuth, User } from '../lib/auth';
import { galleryApi, GalleryPack } from '../lib/gallery';
import { followApi } from '../lib/social';
import { refLink } from '../lib/referral';
import { useT } from '../i18n';
import './Profile.css';
import './AdminPanel.css';

type Tab = 'users' | 'gallery' | 'shots' | 'refs';
type PendingShot = { pack: GalleryPack; shot: NonNullable<GalleryPack['screenshots']>[number] };

/** Админ-панель: пользователи (бан, Pro) и модерация галереи */
export function AdminPanel() {
  const t = useT();
  const navigate = useNavigate();
  const me = useAuth((s) => s.user);
  const [tab, setTab] = useState<Tab>('users');
  const [q, setQ] = useState('');
  const [users, setUsers] = useState<User[]>([]);
  const [packs, setPacks] = useState<GalleryPack[]>([]);
  const [blocked, setBlocked] = useState<GalleryPack[]>([]);
  const [pendingShots, setPendingShots] = useState<PendingShot[]>([]);
  const [lightbox, setLightbox] = useState<string | null>(null);

  const reloadUsers = useCallback(() => { authApi.admin.list().then(setUsers).catch(() => navigate('/profile')); }, [navigate]);
  const reloadGallery = useCallback(() => {
    galleryApi.list().then(setPacks);
    galleryApi.blocked().then(setBlocked);
  }, []);
  const reloadShots = useCallback(() => { galleryApi.pendingScreenshots().then(setPendingShots); }, []);
  useEffect(reloadUsers, [reloadUsers]);
  useEffect(reloadGallery, [reloadGallery]);
  useEffect(reloadShots, [reloadShots]);
  useEffect(() => { if (!isAdmin(me)) navigate('/profile', { replace: true }); }, [me, navigate]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return !needle ? users : users.filter((u) => u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle));
  }, [users, q]);

  /** регистрации по реф-кодам: код → сколько пришло и сколько из них уже на Pro */
  const refs = useMemo(() => {
    const m = new Map<string, { total: number; pro: number }>();
    users.forEach((u) => {
      if (!u.referredBy) return;
      const r = m.get(u.referredBy) ?? { total: 0, pro: 0 };
      r.total++; if (u.plan === 'pro') r.pro++;
      m.set(u.referredBy, r);
    });
    return [...m.entries()].sort((a, b) => b[1].total - a[1].total);
  }, [users]);

  const packNeedle = tab === 'gallery' ? q.trim().toLowerCase() : '';
  const matchesPack = useCallback(
    (p: GalleryPack) => !packNeedle || (p.name ?? '').toLowerCase().includes(packNeedle) || p.author.toLowerCase().includes(packNeedle),
    [packNeedle],
  );
  const filteredPacks = useMemo(() => packs.filter(matchesPack), [packs, matchesPack]);
  const filteredBlocked = useMemo(() => blocked.filter(matchesPack), [blocked, matchesPack]);

  if (!isAdmin(me)) return null;

  async function ban(u: User) {
    try { await authApi.admin.set(u.id, { banned: !u.banned }); reloadUsers(); toast(t(u.banned ? 'admin.unbannedToast' : 'admin.bannedToast')); }
    catch { toast(t('admin.forbidden'), 'err'); }
  }
  async function pro(u: User) {
    const next = u.plan === 'pro' ? 'free' : 'pro';
    try { await authApi.admin.set(u.id, { plan: next }); reloadUsers(); toast(t(next === 'pro' ? 'admin.proGiven' : 'admin.proTaken')); }
    catch { toast(t('admin.forbidden'), 'err'); }
  }
  async function removeUser(u: User) {
    try {
      await authApi.admin.remove(u.id);
      await Promise.all([galleryApi.removeUser(u.id), followApi.removeUser(u.id)]);
      reloadUsers();
      toast(t('account.deleted'));
    } catch { toast(t('admin.forbidden'), 'err'); }
  }
  async function block(p: GalleryPack) { await galleryApi.block(p.id); reloadGallery(); toast(t('admin.blocked')); }
  async function unblock(id: string) { await galleryApi.unblock(id); reloadGallery(); toast(t('admin.unblocked')); }
  async function reviewShot(packId: string, shotId: string, status: 'approved' | 'rejected') {
    await galleryApi.reviewScreenshot(packId, shotId, status);
    reloadShots();
    toast(t(status === 'approved' ? 'admin.shotApproved' : 'admin.shotRejected'));
  }

  return (
    <div>
      <AppHeader />
      <div className="profile-wrap">
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/profile')}><ArrowLeft /> {t('admin.back')}</button>
        <h1 className="h-pixel" style={{ margin: '16px 0 20px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <ShieldCheck /> {t('admin.title')}
        </h1>

        <div className="admin-tabs">
          <button className={`btn btn-sm ${tab === 'users' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('users')}>{t('admin.usersTab')}</button>
          <button className={`btn btn-sm ${tab === 'gallery' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('gallery')}>{t('admin.galleryTab')}</button>
          <button className={`btn btn-sm ${tab === 'refs' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('refs')}>{t('admin.refsTab')}</button>
          <button className={`btn btn-sm ${tab === 'shots' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('shots')}>
            {t('admin.shotsTab')}{pendingShots.length > 0 && <span className="chip chip-gold">{pendingShots.length}</span>}
          </button>
        </div>

        {tab === 'users' ? (
          <>
            <div className="input-icon admin-search">
              <Search />
              <input className="input" placeholder={t('admin.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('admin.search')} />
            </div>
            {filtered.length === 0 ? <p className="muted">{t('admin.noUsers')}</p> : (
              <div className="admin-table panel notch">
                <div className="admin-row admin-head">
                  <span>{t('admin.colUser')}</span><span>{t('admin.colPlan')}</span><span>{t('admin.colStatus')}</span><span>{t('admin.colActions')}</span>
                </div>
                {filtered.map((u) => (
                  <div className="admin-row" key={u.id}>
                    <span className="admin-user">
                      <Avatar user={u} size={32} />
                      <span>
                        <b>{u.name}</b>{u.id === me?.id && <i className="faint"> · {t('admin.you')}</i>}
                        <br /><span className="faint">{u.email}</span>
                      </span>
                    </span>
                    <span>{u.plan === 'pro' ? <span className="chip chip-gold"><Crown /> Pro</span> : <span className="chip">Free</span>}</span>
                    <span>{u.banned ? <span className="chip" style={{ color: 'var(--redstone)' }}>{t('admin.statusBanned')}</span> : <span className="chip chip-grass">{t('admin.statusActive')}</span>}</span>
                    <span className="admin-actions">
                      {u.id !== me?.id && (
                        <>
                          <button className="btn btn-ghost btn-sm" onClick={() => pro(u)}>{u.plan === 'pro' ? t('admin.makeFree') : t('admin.makePro')}</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => ban(u)}><Ban /> {u.banned ? t('admin.unban') : t('admin.ban')}</button>
                          <button className="btn btn-ghost btn-sm" onClick={() => removeUser(u)}><Trash2 /></button>
                        </>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : tab === 'refs' ? (
          <>
            <p className="muted">{t('admin.refHint')}</p>
            {refs.length === 0 ? <p className="muted">{t('admin.noRefs')}</p> : (
              <div className="admin-table panel notch">
                <div className="admin-row admin-head">
                  <span>{t('admin.refCode')}</span><span>{t('admin.refSignups')}</span><span>{t('admin.refPro')}</span><span>{t('admin.refLink')}</span>
                </div>
                {refs.map(([code, r]) => (
                  <div className="admin-row" key={code}>
                    <span><b>{code}</b></span>
                    <span>{r.total}</span>
                    <span>{r.pro}</span>
                    <span className="admin-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(refLink(code)); toast(t('admin.refCopied')); }}>
                        <Copy /> {t('admin.refLink')}
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : tab === 'shots' ? (
          <>
            {pendingShots.length === 0 ? <p className="muted">{t('admin.noShots')}</p> : (
              <div className="admin-shots-grid">
                {pendingShots.map(({ pack, shot }) => (
                  <div className="admin-shot-card checker panel notch" key={shot.id}>
                    <button type="button" className="admin-shot-open" onClick={() => setLightbox(shot.data)} aria-label={t('admin.viewFull')}>
                      <img src={shot.data} alt="" />
                    </button>
                    <div className="admin-shot-info">
                      <b>{pack.name || t('common.untitled')}</b> <span className="faint">· {t('gallery.by', { name: pack.author })}</span>
                    </div>
                    <Link className="btn btn-ghost btn-sm" to={`/pack/${pack.id}`}><ExternalLink /> {t('admin.viewPack')}</Link>
                    <div className="admin-shot-actions">
                      <button className="btn btn-primary btn-sm" onClick={() => reviewShot(pack.id, shot.id, 'approved')}><Check /> {t('admin.approveShot')}</button>
                      <button className="btn btn-ghost btn-sm danger-hover" onClick={() => reviewShot(pack.id, shot.id, 'rejected')}><X /> {t('admin.rejectShot')}</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="input-icon admin-search">
              <Search />
              <input className="input" placeholder={t('admin.searchPacks')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('admin.searchPacks')} />
            </div>
            {filteredPacks.length === 0 ? <p className="muted">{t(packs.length ? 'admin.noMatches' : 'admin.noPacks')}</p> : (
              <div className="admin-table panel notch">
                {filteredPacks.map((p) => (
                  <div className="admin-row admin-row-pack" key={p.id}>
                    <span><b>{p.name || t('common.untitled')}</b> <span className="faint">· {t('gallery.by', { name: p.author })}</span></span>
                    <span className="admin-actions">
                      <Link className="btn btn-ghost btn-sm" to={`/pack/${p.id}`}><ExternalLink /> {t('admin.viewPack')}</Link>
                      <button className="btn btn-ghost btn-sm" onClick={() => block(p)}><Ban /> {t('admin.blockPack')}</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {filteredBlocked.length > 0 && (
              <div className="admin-table panel notch" style={{ marginTop: 16 }}>
                {filteredBlocked.map((p) => (
                  <div className="admin-row admin-row-pack" key={p.id}>
                    <span className="faint"><b>{p.name || t('common.untitled')}</b> · {t('gallery.by', { name: p.author })}</span>
                    <span className="admin-actions">
                      <Link className="btn btn-ghost btn-sm" to={`/pack/${p.id}`}><ExternalLink /> {t('admin.viewPack')}</Link>
                      <button className="btn btn-ghost btn-sm" onClick={() => unblock(p.id)}>{t('admin.unblockPack')}</button>
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
    </div>
  );
}
