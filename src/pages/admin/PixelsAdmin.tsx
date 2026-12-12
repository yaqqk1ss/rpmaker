import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, Flag, Gift, Lock, LockOpen, Loader2, RotateCcw, Search, Trophy, Users, X } from 'lucide-react';
import { Avatar } from '../../components/Avatar';
import { Modal } from '../../components/Modal';
import { PxCoin } from '../../components/PxCoin';
import { toast } from '../../components/Toast';
import { User } from '../../lib/auth';
import { CONFIG_DEFAULTS, fmtPx, pxApi, pxCode, PxConfig, PxEntry, PxEvent, PxLedgerRow, PxWinner, ShopItem } from '../../lib/pixels';
import { PixelIcon } from '../../components/Cosmetics';
import { ago, useT } from '../../i18n';
import './PixelsAdmin.css';

type Sub = 'users' | 'events' | 'ledger' | 'settings';
type Audience = 'all' | 'active7' | 'pro';
type Wallet = { balance: number; frozen: boolean; streak: number };

const DAY = 86400000;
const CONFIG_FIELDS: { key: keyof PxConfig; label: string }[] = [
  { key: 'priceWeek', label: 'priceWeek' }, { key: 'priceMonth', label: 'priceMonth' }, { key: 'maxProDays', label: 'maxProDays' },
  { key: 'dailyReward', label: 'dailyReward' }, { key: 'streakLen', label: 'streakLen' }, { key: 'streakBonus', label: 'streakBonus' },
  { key: 'voteReward', label: 'voteReward' }, { key: 'voteCap', label: 'voteCap' }, { key: 'voterMinAgeDays', label: 'voterMinAgeDays' },
  { key: 'rewardFirstPack', label: 'rewardFirstPack' }, { key: 'rewardFirstExport', label: 'rewardFirstExport' }, { key: 'rewardFirstCollab', label: 'rewardFirstCollab' },
  { key: 'rewardInvite', label: 'rewardInvite' }, { key: 'inviteCap', label: 'inviteCap' }, { key: 'priceHighlight', label: 'priceHighlight' },
  { key: 'maxHighlightHours', label: 'maxHighlightHours' },
];

const toLocalInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const fromLocalInput = (s: string) => new Date(s).getTime();
const intOf = (raw: string) => {
  const n = Number(raw.trim());
  return Number.isInteger(n) ? n : NaN;
};

interface EventForm { id?: string; title: string; description: string; starts: string; ends: string; prizes: string; minEntries: string }
const blankForm = (): EventForm => {
  const now = Date.now();
  return { title: '', description: '', starts: toLocalInput(now), ends: toLocalInput(now + 7 * DAY), prizes: '1000, 500, 250', minEntries: '10' };
};

export function PixelsAdmin({ users }: { users: User[] }) {
  const t = useT();
  const [sub, setSub] = useState<Sub>('users');
  const [q, setQ] = useState('');
  const [wallets, setWallets] = useState<Map<string, Wallet>>(new Map());
  const [ledger, setLedger] = useState<PxLedgerRow[]>([]);
  const [events, setEvents] = useState<PxEvent[]>([]);
  const [pending, setPending] = useState<PxWinner[]>([]);
  const [cfg, setCfg] = useState<Record<keyof PxConfig, string>>(() => cfgToStrings(CONFIG_DEFAULTS));
  const [shop, setShop] = useState<ShopItem[]>([]);
  const [prices, setPrices] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const [adjust, setAdjust] = useState<{ user: User; dir: 'grant' | 'take' } | null>(null);
  const [resetFor, setResetFor] = useState<User | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [audience, setAudience] = useState<Audience>('all');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [form, setForm] = useState<EventForm | null>(null);
  const [confirm, setConfirm] = useState<{ kind: 'close' | 'cancel'; event: PxEvent } | null>(null);
  const [boardOf, setBoardOf] = useState<string | null>(null);
  const [board, setBoard] = useState<PxEntry[] | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [w, l, e, p, c, sh] = await Promise.all([
        pxApi.admin.wallets(), pxApi.admin.ledger(100), pxApi.events(), pxApi.admin.pendingWinners(), pxApi.config(), pxApi.shop(),
      ]);
      setShop(sh);
      setPrices(Object.fromEntries(sh.map((i) => [i.id, String(i.price)])));
      setWallets(new Map(w.map((x) => [x.userId, x])));
      setLedger(l);
      setEvents(e);
      setPending(p);
      setCfg(cfgToStrings(c));
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const nameOf = useCallback((id?: string) => (id ? users.find((u) => u.id === id)?.name ?? id.slice(0, 8) : ''), [users]);
  const errText = (ex: unknown) => t(`px.err.${pxCode(ex)}`, { days: 3, cap: 5 });
  const eventTitle = (id: string) => events.find((e) => e.id === id)?.title ?? id.slice(0, 8);
  const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' });

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (!needle ? users : users.filter((u) => u.name.toLowerCase().includes(needle) || u.email.toLowerCase().includes(needle))).slice(0, 100);
  }, [users, q]);

  function openAdjust(user: User, dir: 'grant' | 'take') { setAmount(''); setReason(''); setAdjust({ user, dir }); }
  function openReset(user: User) { setReason(''); setResetFor(user); }

  const amountN = intOf(amount);
  const reasonOk = reason.trim().length >= 3;

  async function run(fn: () => Promise<unknown>, okMsg: string, after?: () => void) {
    if (busy) return;
    setBusy(true);
    try { await fn(); toast(okMsg, 'ok'); after?.(); await load(); }
    catch (ex) { toast(errText(ex), 'err'); }
    finally { setBusy(false); }
  }

  const submitAdjust = () => adjust && run(
    () => pxApi.admin.adjust(adjust.user.id, adjust.dir === 'take' ? -amountN : amountN, reason.trim()),
    t('admin.px.done'), () => setAdjust(null),
  );
  const submitReset = () => resetFor && run(() => pxApi.admin.reset(resetFor.id, reason.trim()), t('admin.px.done'), () => setResetFor(null));
  const toggleFreeze = (u: User) => run(() => pxApi.admin.freeze(u.id, !wallets.get(u.id)?.frozen), t('admin.px.done'));
  const submitBulk = () => run(async () => {
    const n = await pxApi.admin.bulk(audience, amountN, reason.trim());
    toast(t('admin.px.bulkDone', { n }), 'info');
  }, t('admin.px.done'), () => setBulkOpen(false));

  const bulkReady = Number.isInteger(amountN) && amountN >= 1 && amountN <= 100000 && reasonOk;
  const adjustReady = Number.isInteger(amountN) && amountN >= 1 && amountN <= 1000000 && reasonOk;

  async function saveConfig() {
    const next = {} as PxConfig;
    for (const f of CONFIG_FIELDS) {
      const n = intOf(cfg[f.key]);
      if (!Number.isInteger(n) || n < 0) { toast(t('admin.px.cfgBad'), 'err'); return; }
      next[f.key] = n;
    }
    await run(() => pxApi.admin.setConfig(next), t('admin.px.cfgSaved'));
  }

  function saveItem(item: ShopItem, active: boolean) {
    const price = intOf(prices[item.id] ?? '');
    if (!Number.isInteger(price) || price < 1) { toast(t('admin.px.cfgBad'), 'err'); return; }
    return run(() => pxApi.admin.setShopItem(item.id, price, active), t('admin.px.shopSaved'));
  }

  function editEvent(e: PxEvent) {
    setForm({
      id: e.id, title: e.title, description: e.description, starts: toLocalInput(e.startsAt), ends: toLocalInput(e.endsAt),
      prizes: e.prizes.join(', '), minEntries: String(e.minEntries),
    });
  }
  async function saveEvent() {
    if (!form) return;
    const prizes = form.prizes.split(/[,\s;]+/).filter(Boolean).map(Number);
    const startsAt = fromLocalInput(form.starts);
    const endsAt = fromLocalInput(form.ends);
    const minEntries = intOf(form.minEntries);
    if (form.title.trim().length < 3 || !prizes.length || prizes.some((p) => !Number.isInteger(p) || p < 1) || !Number.isFinite(startsAt) || !Number.isFinite(endsAt)
      || endsAt <= startsAt || !Number.isInteger(minEntries) || minEntries < 1) {
      toast(t('px.err.bad_event'), 'err');
      return;
    }
    await run(
      () => pxApi.admin.saveEvent({ id: form.id, title: form.title.trim(), description: form.description.trim(), startsAt, endsAt, prizes, minEntries }),
      t('admin.px.eventSaved'), () => setForm(null),
    );
  }
  async function confirmEvent() {
    if (!confirm) return;
    const { kind, event } = confirm;
    await run(async () => {
      if (kind === 'close') toast(t('admin.px.eventClosed', { n: await pxApi.admin.closeEvent(event.id) }), 'info');
      else await pxApi.admin.cancelEvent(event.id);
    }, t('admin.px.done'), () => setConfirm(null));
  }
  async function openBoard(e: PxEvent) {
    if (boardOf === e.id) { setBoardOf(null); return; }
    setBoardOf(e.id);
    setBoard(null);
    try { setBoard(await pxApi.board(e.id)); } catch (ex) { toast(errText(ex), 'err'); setBoardOf(null); }
  }
  async function disqualify(e: PxEvent, entry: PxEntry) {
    await run(async () => {
      await pxApi.admin.disqualify(e.id, entry.userId, !entry.disqualified);
      setBoard(await pxApi.board(e.id));
    }, t('admin.px.done'));
  }
  const decide = (w: PxWinner, approve: boolean) => run(() => pxApi.admin.decideWinner(w.id, approve), t(approve ? 'admin.px.approved' : 'admin.px.rejected'));

  const kindLabel = (r: PxLedgerRow) => {
    if (r.kind === 'buy_pro') return t(r.reason === 'month' ? 'px.kind.buyMonth' : 'px.kind.buyWeek');
    if (r.kind === 'daily') return t('px.kind.daily');
    const base = t(`px.kind.${r.kind}`);
    const reason = r.kind === 'achievement' ? t(`px.ach.${r.reason}`) : r.kind === 'shop' ? t(`px.items.${r.reason}`) : r.reason;
    return reason ? `${base}: ${reason}` : base;
  };

  if (failed) return <p className="muted">{t('px.loadFail')}</p>;

  return (
    <div className="pxa">
      <div className="pxa-subtabs">
        {(['users', 'events', 'ledger', 'settings'] as const).map((s) => (
          <button key={s} className={`btn btn-sm ${sub === s ? 'btn-lapis' : 'btn-ghost'}`} onClick={() => setSub(s)}>
            {t(`admin.px.${s}Tab`)}{s === 'events' && pending.length > 0 && <span className="chip chip-gold">{pending.length}</span>}
          </button>
        ))}
      </div>

      {sub === 'users' && (
        <>
          <div className="panel notch pxa-card">
            <h3 className="h-pixel"><Gift /> {t('admin.px.bulkTitle')}</h3>
            <div className="pxa-form">
              <label className="field"><span>{t('admin.px.audience')}</span>
                <select className="select" value={audience} onChange={(e) => setAudience(e.target.value as Audience)}>
                  <option value="all">{t('admin.px.audAll')}</option>
                  <option value="active7">{t('admin.px.audActive7')}</option>
                  <option value="pro">{t('admin.px.audPro')}</option>
                </select>
              </label>
              <label className="field"><span>{t('admin.px.amount')}</span>
                <input className="input" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} />
              </label>
              <label className="field pxa-wide"><span>{t('admin.px.reason')}</span>
                <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
              </label>
              <button className="btn btn-primary" disabled={!bulkReady || busy} onClick={() => setBulkOpen(true)}><Users /> {t('admin.px.bulkGo')}</button>
            </div>
          </div>

          <div className="input-icon admin-search" style={{ marginTop: 16 }}>
            <Search />
            <input className="input" placeholder={t('admin.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('admin.search')} />
          </div>
          <div className="admin-table panel notch">
            {filtered.map((u) => {
              const w = wallets.get(u.id);
              return (
                <div className="pxa-row" key={u.id}>
                  <span className="admin-user">
                    <Avatar user={u} size={32} />
                    <span><b>{u.name}</b><span className="faint">{u.email}</span></span>
                  </span>
                  <span className="pxa-bal"><PxCoin size={16} /> <b>{fmtPx(w?.balance ?? 0, t.locale)}</b>{w?.frozen && <span className="chip" style={{ color: 'var(--redstone)' }}>{t('admin.px.frozenChip')}</span>}</span>
                  <span className="admin-actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => openAdjust(u, 'grant')}>+ {t('admin.px.grant')}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => openAdjust(u, 'take')}>− {t('admin.px.take')}</button>
                    <button className="btn btn-ghost btn-sm danger-hover" disabled={!w?.balance} onClick={() => openReset(u)}><RotateCcw /> {t('admin.px.reset')}</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => toggleFreeze(u)}>{w?.frozen ? <LockOpen /> : <Lock />} {t(w?.frozen ? 'admin.px.unfreeze' : 'admin.px.freeze')}</button>
                  </span>
                </div>
              );
            })}
          </div>
        </>
      )}

      {sub === 'events' && (
        <>
          <h3 className="h-pixel admin-sub" style={{ marginTop: 0 }}>{t('admin.px.winnersTitle')}</h3>
          {pending.length === 0 ? <p className="muted">{t('admin.px.noWinners')}</p> : (
            <div className="admin-table panel notch">
              {pending.map((w) => (
                <div className="pxa-row" key={w.id}>
                  <span>
                    <span className="chip chip-gold">#{w.place}</span> <b>{nameOf(w.userId)}</b>
                    <br /><span className="faint">{eventTitle(w.eventId)} · {t('px.event.votesCount', { n: w.votes })}</span>
                  </span>
                  <span className="px-price"><PxCoin size={16} /> {fmtPx(w.prize, t.locale)}</span>
                  <span className="admin-actions">
                    {w.packId && <Link className="btn btn-ghost btn-sm" to={`/pack/${w.packId}`}><ExternalLink /> {t('admin.viewPack')}</Link>}
                    <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => decide(w, true)}><Check /> {t('admin.px.approve')}</button>
                    <button className="btn btn-ghost btn-sm danger-hover" disabled={busy} onClick={() => decide(w, false)}><X /> {t('admin.px.reject')}</button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <h3 className="h-pixel admin-sub">{form?.id ? t('admin.px.editEvent') : t('admin.px.newEvent')}</h3>
          {form ? (
            <div className="panel notch pxa-card">
              <div className="pxa-form pxa-form-event">
                <label className="field pxa-wide"><span>{t('admin.px.evTitle')}</span>
                  <input className="input" maxLength={80} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
                </label>
                <label className="field pxa-wide"><span>{t('admin.px.evDescription')}</span>
                  <textarea className="textarea" maxLength={600} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
                </label>
                <label className="field"><span>{t('admin.px.evStarts')}</span>
                  <input className="input" type="datetime-local" value={form.starts} onChange={(e) => setForm({ ...form, starts: e.target.value })} />
                </label>
                <label className="field"><span>{t('admin.px.evEnds')}</span>
                  <input className="input" type="datetime-local" value={form.ends} onChange={(e) => setForm({ ...form, ends: e.target.value })} />
                </label>
                <label className="field"><span>{t('admin.px.evPrizes')}</span>
                  <input className="input" value={form.prizes} onChange={(e) => setForm({ ...form, prizes: e.target.value })} />
                </label>
                <label className="field"><span>{t('admin.px.evMin')}</span>
                  <input className="input" inputMode="numeric" value={form.minEntries} onChange={(e) => setForm({ ...form, minEntries: e.target.value })} />
                </label>
              </div>
              <div className="pxa-foot">
                <button className="btn btn-ghost" onClick={() => setForm(null)}>{t('common.cancel')}</button>
                <button className="btn btn-primary" disabled={busy} onClick={saveEvent}>{busy ? <Loader2 className="spin" /> : <Check />} {t('common.save')}</button>
              </div>
            </div>
          ) : <div><button className="btn btn-primary" onClick={() => setForm(blankForm())}><Trophy /> {t('admin.px.newEvent')}</button></div>}

          <h3 className="h-pixel admin-sub">{t('px.contests.title')}</h3>
          {events.length === 0 ? <p className="muted">{t('px.contests.empty')}</p> : (
            <div className="admin-table panel notch">
              {events.map((e) => (
                <div key={e.id}>
                  <div className="pxa-row">
                    <span>
                      <b>{e.title}</b> <span className={`chip ${e.status === 'active' ? 'chip-grass' : ''}`}>{t(`px.contests.status.${e.status}`)}</span>
                      <br /><span className="faint">{dateTime(e.startsAt)} — {dateTime(e.endsAt)} · {t('px.contests.entries', { n: e.entries })} · {e.prizes.join(' / ')} px</span>
                    </span>
                    <span />
                    <span className="admin-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => openBoard(e)}><Users /> {t('admin.px.participants')}</button>
                      {e.status === 'active' && (
                        <>
                          <button className="btn btn-ghost btn-sm" onClick={() => editEvent(e)}>{t('admin.px.edit')}</button>
                          <button className="btn btn-primary btn-sm" onClick={() => setConfirm({ kind: 'close', event: e })}><Flag /> {t('admin.px.finish')}</button>
                          <button className="btn btn-ghost btn-sm danger-hover" onClick={() => setConfirm({ kind: 'cancel', event: e })}><X /> {t('admin.px.cancelEvent')}</button>
                        </>
                      )}
                    </span>
                  </div>
                  {boardOf === e.id && (
                    <div className="pxa-board">
                      {board === null ? <Loader2 className="spin" /> : board.length === 0 ? <span className="muted">{t('px.event.noEntries')}</span> : board.map((x) => (
                        <div key={x.userId} className={`pxa-entry${x.disqualified ? ' px-dq' : ''}`}>
                          <b>{x.userName}</b>
                          <Link className="inline-link" to={`/pack/${x.packId}`}>{x.packName || t('common.untitled')}</Link>
                          <span className="faint">{t('px.event.votesCount', { n: x.votes })}</span>
                          {e.status === 'active' && (
                            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => disqualify(e, x)}>
                              {t(x.disqualified ? 'admin.px.restore' : 'admin.px.disqualify')}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {sub === 'ledger' && (
        ledger.length === 0 ? <p className="muted">{t('admin.px.ledgerEmpty')}</p> : (
          <div className="admin-table panel notch">
            {ledger.map((r) => (
              <div className="pxa-row pxa-ledger" key={r.id}>
                <span><b>{nameOf(r.userId)}</b><br /><span className="faint">{kindLabel(r)}{r.actor ? ` · ${t('admin.px.byAdmin', { name: nameOf(r.actor) })}` : ''}</span></span>
                <b className={r.delta > 0 ? 'px-plus' : 'px-minus'}>{r.delta > 0 ? '+' : ''}{fmtPx(r.delta, t.locale)}</b>
                <span className="faint">{fmtPx(r.balanceAfter, t.locale)} px · {ago(r.createdAt, t)}</span>
              </div>
            ))}
          </div>
        )
      )}

      {sub === 'settings' && (
        <div className="panel notch pxa-card">
          <h3 className="h-pixel">{t('admin.px.cfgTitle')}</h3>
          <div className="pxa-form pxa-form-cfg">
            {CONFIG_FIELDS.map((f) => (
              <label className="field" key={f.key}><span>{t(`admin.px.cfg.${f.label}`)}</span>
                <input className="input" inputMode="numeric" value={cfg[f.key]} aria-invalid={!Number.isInteger(intOf(cfg[f.key]))}
                  onChange={(e) => setCfg({ ...cfg, [f.key]: e.target.value })} />
              </label>
            ))}
          </div>
          <div className="pxa-foot">
            <button className="btn btn-primary" disabled={busy} onClick={saveConfig}>{busy ? <Loader2 className="spin" /> : <Check />} {t('common.save')}</button>
          </div>
        </div>
      )}

      {sub === 'settings' && shop.length > 0 && (
        <div className="panel notch pxa-card">
          <h3 className="h-pixel">{t('admin.px.shopTitle')}</h3>
          <div className="pxa-shop">
            {shop.map((it) => (
              <div key={it.id} className="pxa-shop-row">
                <span className="pxa-shop-name">
                  {it.kind === 'badge' ? <PixelIcon id={it.id} size={22} /> : <i className={`pxa-frame-dot frame-${it.id}`} />}
                  <b>{t(`px.items.${it.id}`)}</b>
                  <span className="faint">{t(it.kind === 'badge' ? 'admin.px.shopBadge' : 'admin.px.shopFrame')}</span>
                </span>
                <input className="input" inputMode="numeric" aria-label={t('admin.px.shopPrice')} value={prices[it.id] ?? ''} aria-invalid={!Number.isInteger(intOf(prices[it.id] ?? ''))}
                  onChange={(e) => setPrices({ ...prices, [it.id]: e.target.value })} />
                <label className="pxa-shop-active"><input type="checkbox" checked={it.active} disabled={busy} onChange={(e) => saveItem(it, e.target.checked)} /> {t('admin.px.shopActive')}</label>
                <button className="btn btn-sm btn-ghost" disabled={busy || prices[it.id] === String(it.price)} onClick={() => saveItem(it, it.active)}><Check /> {t('common.save')}</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <Modal open={!!adjust} onClose={() => setAdjust(null)} title={adjust ? t(adjust.dir === 'grant' ? 'admin.px.grantTitle' : 'admin.px.takeTitle', { name: adjust.user.name }) : ''} width={440}>
        <div className="auth-form">
          <label className="field"><span>{t('admin.px.amount')}</span>
            <input className="input" inputMode="numeric" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label className="field"><span>{t('admin.px.reason')}</span>
            <input className="input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="pxa-foot">
            <button className="btn btn-ghost" onClick={() => setAdjust(null)}>{t('common.cancel')}</button>
            <button className="btn btn-primary" disabled={!adjustReady || busy} onClick={submitAdjust}>{busy ? <Loader2 className="spin" /> : <Check />} {t('common.save')}</button>
          </div>
        </div>
      </Modal>

      <Modal open={!!resetFor} onClose={() => setResetFor(null)} title={resetFor ? t('admin.px.resetTitle', { name: resetFor.name }) : ''} width={440}>
        <div className="auth-form">
          <p className="muted" style={{ marginTop: 0 }}>{t('admin.px.resetText', { n: fmtPx(wallets.get(resetFor?.id ?? '')?.balance ?? 0, t.locale) })}</p>
          <label className="field"><span>{t('admin.px.reason')}</span>
            <input className="input" autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="pxa-foot">
            <button className="btn btn-ghost" onClick={() => setResetFor(null)}>{t('common.cancel')}</button>
            <button className="btn btn-danger" disabled={!reasonOk || busy} onClick={submitReset}>{busy ? <Loader2 className="spin" /> : <RotateCcw />} {t('admin.px.reset')}</button>
          </div>
        </div>
      </Modal>

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title={t('admin.px.bulkTitle')} width={460}>
        <p className="muted" style={{ marginTop: 0 }}>{t('admin.px.bulkConfirm', { amount: fmtPx(amountN || 0, t.locale), audience: t(`admin.px.aud${audience === 'all' ? 'All' : audience === 'pro' ? 'Pro' : 'Active7'}`) })}</p>
        <div className="pxa-foot">
          <button className="btn btn-ghost" onClick={() => setBulkOpen(false)}>{t('common.cancel')}</button>
          <button className="btn btn-primary" disabled={busy} onClick={submitBulk}>{busy ? <Loader2 className="spin" /> : <Gift />} {t('admin.px.bulkGo')}</button>
        </div>
      </Modal>

      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={confirm ? t(confirm.kind === 'close' ? 'admin.px.finish' : 'admin.px.cancelEvent') : ''} width={460}>
        {confirm && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>{t(confirm.kind === 'close' ? 'admin.px.closeConfirm' : 'admin.px.cancelConfirm', { title: confirm.event.title })}</p>
            <div className="pxa-foot">
              <button className="btn btn-ghost" onClick={() => setConfirm(null)}>{t('common.cancel')}</button>
              <button className={`btn ${confirm.kind === 'close' ? 'btn-primary' : 'btn-danger'}`} disabled={busy} onClick={confirmEvent}>
                {busy ? <Loader2 className="spin" /> : <Check />} {t('admin.px.confirm')}
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function cfgToStrings(c: PxConfig): Record<keyof PxConfig, string> {
  return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])) as Record<keyof PxConfig, string>;
}
