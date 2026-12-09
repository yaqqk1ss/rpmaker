import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Ban, Check, Copy, Crown, ExternalLink, Handshake, ShieldCheck, Search, Trash2, X } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { Avatar } from '../components/Avatar';
import { Lightbox } from '../components/Lightbox';
import { Modal } from '../components/Modal';
import { RefreshButton } from '../components/RefreshButton';
import { toast } from '../components/Toast';
import { authApi, isAdmin, useAuth, User } from '../lib/auth';
import { galleryApi, GalleryPack } from '../lib/gallery';
import { followApi } from '../lib/social';
import { cleanRef, refLink } from '../lib/referral';
import { copyText } from '../lib/clipboard';
import { eur, eurToCents, partnerApi, Payout } from '../lib/partner';
import { useT } from '../i18n';
import './Profile.css';
import './AdminPanel.css';

type Tab = 'users' | 'gallery' | 'shots' | 'refs';
type PendingShot = { pack: GalleryPack; shot: NonNullable<GalleryPack['screenshots']>[number] };

/** Админ-панель: пользователи (бан, Pro) и модерация галереи */
const REVOKED_KEY = 'rpm.admin.revokedCodes';
/** Коды бывших партнёров: сервер при снятии обнуляет partner_code, а статистика по ним остаётся, поэтому прячем из списка «других» кодов */
function readRevoked(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(REVOKED_KEY) ?? '[]') as string[]); } catch { return new Set(); }
}
function rememberRevoked(code: string) {
  const set = readRevoked(); set.add(code);
  try { localStorage.setItem(REVOKED_KEY, JSON.stringify([...set])); } catch { /* ignore */ }
}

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

  const [pStats, setPStats] = useState<Awaited<ReturnType<typeof partnerApi.admin.stats>>>([]);
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [pick, setPick] = useState('');
  const [pickQ, setPickQ] = useState('');
  const [pickCode, setPickCode] = useState('');
  const [revoke, setRevoke] = useState<User | null>(null);
  const [revokedRev, setRevokedRev] = useState(0);
  const [rates, setRates] = useState<{ signupCents: number; proCents: number } | null>(null);
  const [signupIn, setSignupIn] = useState<string | null>(null);
  const [proIn, setProIn] = useState<string | null>(null);

  const reloadUsers = useCallback(() => authApi.admin.list().then(setUsers).catch(() => navigate('/profile')), [navigate]);
  const reloadGallery = useCallback(() => Promise.all([
    galleryApi.list().then(setPacks),
    galleryApi.blocked().then(setBlocked),
  ]), []);
  const reloadShots = useCallback(() => galleryApi.pendingScreenshots().then(setPendingShots), []);
  // пока partners.sql не применён, RPC нет — тихо оставляем пустые списки
  const reloadPartners = useCallback(() => Promise.all([
    partnerApi.admin.stats().then(setPStats).catch(() => setPStats([])),
    partnerApi.admin.payouts().then(setPayouts).catch(() => setPayouts([])),
    partnerApi.admin.rates().then((r) => {
      setRates(r);
      setSignupIn((cur) => cur ?? (r.signupCents / 100).toString());
      setProIn((cur) => cur ?? (r.proCents / 100).toString());
    }).catch(() => setRates(null)),
  ]), []);
  const reloadAll = useCallback(() => Promise.all([reloadUsers(), reloadGallery(), reloadShots(), reloadPartners()]), [reloadUsers, reloadGallery, reloadShots, reloadPartners]);
  useEffect(() => { reloadAll(); }, [reloadAll]);
  useEffect(() => { if (!isAdmin(me)) navigate('/profile', { replace: true }); }, [me, navigate]);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return !needle ? users : users.filter((u) => u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle));
  }, [users, q]);

  /** Партнёры, их цифры по коду (считает сервер — только подтверждённые почты) и «чужие» реф-коды */
  const partners = useMemo(() => users.filter((u) => u.partner), [users]);
  const statOf = useCallback((code?: string) => pStats.find((s) => s.code === code), [pStats]);
  const otherRefs = useMemo(() => {
    const own = new Set(partners.map((u) => u.partnerCode));
    const gone = readRevoked();
    return pStats.filter((s) => !own.has(s.code) && !gone.has(s.code)).sort((a, b) => b.total - a.total);
  }, [pStats, partners, revokedRev]);
  const pendingOf = useCallback((userId: string) => payouts.filter((p) => p.userId === userId && p.status === 'pending').reduce((n, p) => n + p.amountCents, 0), [payouts]);
  const candidates = useMemo(() => {
    const needle = pickQ.trim().toLowerCase();
    return users.filter((u) => !u.partner && u.id !== me?.id && (!needle || u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle))).slice(0, 50);
  }, [users, pickQ, me?.id]);
  const nameOf = (id: string) => users.find((u) => u.id === id)?.name ?? id.slice(0, 8);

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
  async function copyLink(code: string) {
    const ok = await copyText(refLink(code));
    toast(t(ok ? 'admin.refCopied' : 'partner.copyFail'), ok ? 'ok' : 'err');
  }
  async function addPartner() {
    if (!pick) return;
    try {
      await partnerApi.admin.setPartner(pick, pickCode);
      toast(t('admin.partnerAdded'));
      setPick(''); setPickQ(''); setPickCode('');
      await Promise.all([reloadUsers(), reloadPartners()]);
    } catch (ex) {
      const c = (ex as Error).message;
      toast(t(c === 'code_taken' ? 'admin.codeTaken' : c === 'bad_code' ? 'admin.badCode' : 'admin.partnerFail'), 'err');
    }
  }
  async function revokePartner(u: User) {
    try {
      await partnerApi.admin.setPartner(u.id, null);
      // код снятого партнёра не должен всплывать в «Решта реф-кодів»
      if (u.partnerCode) { rememberRevoked(u.partnerCode); setRevokedRev((n) => n + 1); }
      toast(t('admin.partnerRevoked'), 'info');
      setRevoke(null);
      await Promise.all([reloadUsers(), reloadPartners()]);
    } catch { toast(t('admin.partnerFail'), 'err'); }
  }
  const newSignup = eurToCents(signupIn ?? '');
  const newPro = eurToCents(proIn ?? '');
  const ratesDirty = !!rates && newSignup !== null && newPro !== null && (newSignup !== rates.signupCents || newPro !== rates.proCents);
  async function saveRates() {
    if (newSignup === null || newPro === null) return;
    try {
      await partnerApi.admin.setRates(newSignup, newPro);
      toast(t('admin.ratesSaved'));
      await reloadPartners();
    } catch (ex) {
      toast(t((ex as Error).message === 'bad_rate' ? 'admin.ratesBad' : 'admin.partnerFail'), 'err');
    }
  }
  async function markPaid(id: string) {
    try { await partnerApi.admin.markPaid(id); toast(t('admin.payoutMarked')); await reloadPartners(); }
    catch { toast(t('admin.partnerFail'), 'err'); }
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
          <RefreshButton onRefresh={reloadAll} />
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
                    <span>{u.partner ? <span className="chip chip-gold"><Handshake /> {t('profile.planPartner')}</span>
                      : u.plan === 'pro' ? <span className="chip chip-gold"><Crown /> Pro</span> : <span className="chip">Free</span>}</span>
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

            {/* ---- цены ---- */}
            {rates && (
              <div className="admin-table panel notch admin-partner-add">
                <h3 className="h-pixel">{t('admin.ratesTitle')}</h3>
                <p className="muted" style={{ marginTop: 0 }}>{t('admin.ratesHint')}</p>
                <div className="admin-partner-form">
                  <label className="field">
                    <span>{t('admin.rateSignup')}</span>
                    <input className="input" inputMode="decimal" value={signupIn ?? ''} aria-invalid={newSignup === null}
                      onChange={(e) => setSignupIn(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>{t('admin.ratePro')}</span>
                    <input className="input" inputMode="decimal" value={proIn ?? ''} aria-invalid={newPro === null}
                      onChange={(e) => setProIn(e.target.value)} />
                  </label>
                  <button className="btn btn-primary" disabled={!ratesDirty} onClick={saveRates}><Check /> {t('admin.ratesSave')}</button>
                </div>
              </div>
            )}

            {/* ---- добавить партнёра ---- */}
            <div className="admin-table panel notch admin-partner-add">
              <h3 className="h-pixel">{t('admin.addPartnerTitle')}</h3>
              <div className="admin-partner-form">
                <input className="input" value={pickQ} placeholder={t('admin.search')} aria-label={t('admin.search')}
                  onChange={(e) => { setPickQ(e.target.value); setPick(''); }} />
                <select className="select" value={pick} aria-label={t('admin.pickUser')}
                  onChange={(e) => {
                    setPick(e.target.value);
                    const u = users.find((x) => x.id === e.target.value);
                    if (u) setPickCode(cleanRef(u.name));
                  }}>
                  <option value="">{t('admin.pickUser')}</option>
                  {candidates.map((u) => <option key={u.id} value={u.id}>{u.name} · {u.email}</option>)}
                </select>
                <input className="input" value={pickCode} maxLength={32} placeholder={t('admin.codePh')} aria-label={t('admin.refCode')}
                  onChange={(e) => setPickCode(cleanRef(e.target.value))} />
                <button className="btn btn-primary" disabled={!pick || !pickCode} onClick={addPartner}><Handshake /> {t('admin.addPartner')}</button>
              </div>
            </div>

            {/* ---- партнёры ---- */}
            <h3 className="h-pixel admin-sub">{t('admin.partnersTitle')}</h3>
            {partners.length === 0 ? <p className="muted">{t('admin.noPartners')}</p> : (
              <div className="admin-table panel notch">
                <div className="admin-row admin-head admin-row-partner">
                  <span>{t('admin.colUser')}</span><span>{t('admin.refCode')}</span><span>{t('admin.refConfirmed')}</span><span>{t('admin.refPro')}</span><span>{t('admin.refEarned')}</span><span>{t('admin.colActions')}</span>
                </div>
                {partners.map((u) => {
                  const s = statOf(u.partnerCode);
                  const pending = pendingOf(u.id);
                  return (
                    <div className="admin-row admin-row-partner" key={u.id}>
                      <span className="admin-user">
                        <Avatar user={u} size={32} />
                        <span><b>{u.name}</b><br /><span className="faint">{u.email}</span></span>
                      </span>
                      <span><b>{u.partnerCode}</b></span>
                      <span>{s?.confirmed ?? 0}<span className="faint"> / {s?.total ?? 0}</span></span>
                      <span>{s?.pro ?? 0}</span>
                      <span>≈ {eur(s?.earnedCents ?? 0)}{pending > 0 && <><br /><span className="chip chip-gold">{t('admin.payoutPending')}: {eur(pending)}</span></>}</span>
                      <span className="admin-actions">
                        <Link className="btn btn-ghost btn-sm" to={`/u/${u.id}`}><ExternalLink /> {t('admin.openProfile')}</Link>
                        <button className="btn btn-ghost btn-sm" aria-label={t('admin.refLink')} onClick={() => copyLink(u.partnerCode ?? '')}><Copy /></button>
                        <button className="btn btn-ghost btn-sm danger-hover" onClick={() => setRevoke(u)}><Ban /> {t('admin.revokePartner')}</button>
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            {/* ---- заявки на вывод ---- */}
            <h3 className="h-pixel admin-sub">{t('admin.payoutsTitle')}</h3>
            {payouts.length === 0 ? <p className="muted">{t('admin.noPayouts')}</p> : (
              <div className="admin-table panel notch">
                {payouts.map((p) => (
                  <div className="admin-row admin-row-pack" key={p.id}>
                    <span>
                      <b>{eur(p.amountCents)}</b> · <Link className="inline-link" to={`/u/${p.userId}`}>{nameOf(p.userId)}</Link>
                      {p.closesPartnership && <> <span className="chip chip-gold">{t('admin.closesPartnership')}</span></>}
                      <br /><span className="faint">{p.contact} · {new Date(p.createdAt).toLocaleDateString(t.locale)}</span>
                    </span>
                    <span className="admin-actions">
                      {p.status === 'paid'
                        ? <span className="chip chip-grass"><Check /> {t('admin.payoutPaid')}</span>
                        : <button className="btn btn-primary btn-sm" onClick={() => markPaid(p.id)}><Check /> {t('admin.markPaid')}</button>}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {/* ---- остальные реф-коды ---- */}
            <h3 className="h-pixel admin-sub">{t('admin.otherRefs')}</h3>
            {otherRefs.length === 0 ? <p className="muted">{t('admin.noRefs')}</p> : (
              <div className="admin-table panel notch">
                <div className="admin-row admin-head">
                  <span>{t('admin.refCode')}</span><span>{t('admin.refConfirmed')}</span><span>{t('admin.refPro')}</span><span>{t('admin.refLink')}</span>
                </div>
                {otherRefs.map((r) => (
                  <div className="admin-row" key={r.code}>
                    <span><b>{r.code}</b></span>
                    <span>{r.confirmed}<span className="faint"> / {r.total}</span></span>
                    <span>{r.pro}</span>
                    <span className="admin-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => copyLink(r.code)}>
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
      <Modal open={!!revoke} onClose={() => setRevoke(null)} title={t('admin.revokeTitle')} width={440}>
        <p className="muted" style={{ marginTop: 0 }}>{t('admin.revokeText', { name: revoke?.name ?? '' })}</p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
          <button className="btn btn-ghost" onClick={() => setRevoke(null)}>{t('common.cancel')}</button>
          <button className="btn btn-danger" onClick={() => revoke && revokePartner(revoke)}><Ban /> {t('admin.revokePartner')}</button>
        </div>
      </Modal>
    </div>
  );
}
