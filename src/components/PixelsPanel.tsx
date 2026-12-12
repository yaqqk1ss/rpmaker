import { useCallback, useEffect, useState } from 'react';
import { Check, Clock, Crown, Gift, Loader2, Trophy } from 'lucide-react';
import { Modal } from './Modal';
import { RefreshButton } from './RefreshButton';
import { ContestBody } from './ContestBody';
import { PxCoin } from './PxCoin';
import { AchievementsCard, CosmeticsShop, HighlightShop, InviteCard } from './PixelsExtras';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { fmtPx, PRO_DAYS, ProPlan, pxApi, pxCode, PxEvent, PxLedgerRow, usePx } from '../lib/pixels';
import { ago, useT } from '../i18n';
import './Pixels.css';

const DAY = 86400000;

export function PixelsPanel() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const wallet = usePx((s) => s.wallet);
  const config = usePx((s) => s.config);
  const refresh = usePx((s) => s.refresh);
  const [history, setHistory] = useState<PxLedgerRow[]>([]);
  const [events, setEvents] = useState<PxEvent[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [buy, setBuy] = useState<ProPlan | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [, h, e] = await Promise.all([refresh(), pxApi.history(user.id), pxApi.events()]);
      setHistory(h);
      setEvents(e);
    } catch (ex) { setFailed(true); throw ex; }
  }, [user.id, refresh]);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const errText = (ex: unknown) => t(`px.err.${pxCode(ex)}`);
  const date = (ts: number) => new Date(ts).toLocaleDateString(t.locale);
  const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' });

  async function claim() {
    if (busy) return;
    setBusy(true);
    try {
      const r = await pxApi.claimDaily();
      toast(t('px.daily.got', { n: r.reward, streak: r.streak }), 'ok');
      await load();
    } catch (ex) {
      toast(errText(ex), 'err');
      load().catch(() => {});
    } finally { setBusy(false); }
  }

  async function confirmBuy() {
    if (!buy || busy) return;
    setBusy(true);
    try {
      const r = await pxApi.buyPro(buy);
      await Promise.all([load(), useAuth.getState().update({})]);
      toast(t('px.shop.bought', { date: date(r.proUntil) }), 'ok');
      setBuy(null);
    } catch (ex) {
      toast(errText(ex), 'err');
      load().catch(() => {});
    } finally { setBusy(false); }
  }

  const now = Date.now();
  const stockDays = wallet && wallet.proUntil > now ? (wallet.proUntil - now) / DAY : 0;
  const subscribed = user.plan === 'pro' && !user.pxProUntil;
  const filled = !wallet || wallet.streak === 0 ? 0 : ((wallet.streak - 1) % config.streakLen) + 1;
  const offers: { plan: ProPlan; price: number }[] = [{ plan: 'week', price: config.priceWeek }, { plan: 'month', price: config.priceMonth }];
  const selected = events.find((e) => e.id === openId) ?? null;

  const kindLabel = (r: PxLedgerRow) => {
    if (r.kind === 'daily') return t('px.kind.daily');
    if (r.kind === 'buy_pro') return t(r.reason === 'month' ? 'px.kind.buyMonth' : 'px.kind.buyWeek');
    const base = t(`px.kind.${r.kind}`);
    const reason = r.kind === 'achievement' ? t(`px.ach.${r.reason}`) : r.kind === 'shop' ? t(`px.items.${r.reason}`) : r.reason;
    return reason ? `${base}: ${reason}` : base;
  };

  if (failed && !wallet) {
    return (
      <div className="panel notch px-card">
        <p className="muted">{t('px.loadFail')}</p>
        <RefreshButton onRefresh={load} />
      </div>
    );
  }

  return (
    <div className="px">
      <div className="px-head">
        <div>
          <h2 className="h-pixel">{t('px.title')}</h2>
          <p className="muted">{t('px.intro')}</p>
        </div>
        <RefreshButton onRefresh={load} />
      </div>

      {wallet?.frozen && <div className="panel notch px-card px-frozen" role="status"><b>{t('px.frozen')}</b></div>}

      <div className="px-grid">
        <div className="panel notch px-card">
          <span className="faint">{t('px.balance')}</span>
          <div className="px-balance">
            <PxCoin size={34} />
            <b className="h-pixel">{wallet ? fmtPx(wallet.balance, t.locale) : '—'}</b>
            <span className="muted">px</span>
          </div>
          {wallet && wallet.proUntil > now && <span className="chip chip-gold" style={{ justifySelf: 'start' }}><Crown /> {t('px.shop.have', { date: date(wallet.proUntil) })}</span>}
        </div>

        <div className="panel notch px-card">
          <span className="faint">{t('px.daily.title')}</span>
          <div className="px-streak" aria-label={t('px.daily.streak', { n: wallet?.streak ?? 0 })}>
            {Array.from({ length: config.streakLen }, (_, i) => <i key={i} className={i < filled ? 'on' : ''} />)}
          </div>
          <p className="muted px-note">{t('px.daily.streak', { n: wallet?.streak ?? 0 })} · {t('px.daily.hint', { len: config.streakLen, bonus: config.streakBonus })}</p>
          <button className="btn btn-gold" disabled={busy || !wallet || wallet.claimedToday || wallet.frozen} onClick={claim}>
            {busy ? <Loader2 className="spin" /> : wallet?.claimedToday ? <Check /> : <Gift />}{' '}
            {wallet?.claimedToday ? t('px.daily.claimed') : t('px.daily.claim', { n: config.dailyReward })}
          </button>
        </div>
      </div>

      <h3 className="h-pixel px-sub">{t('px.ach.title')}</h3>
      <AchievementsCard />

      <h3 className="h-pixel px-sub">{t('px.invite.title')}</h3>
      <InviteCard />

      <h3 className="h-pixel px-sub">{t('px.shop.title')}</h3>
      <div className="panel notch px-card">
        {subscribed ? <p className="muted px-note">{t('px.shop.proSub')}</p> : (
          <>
            <div className="px-shop">
              {offers.map(({ plan, price }) => {
                const short = wallet ? price - wallet.balance : price;
                const over = stockDays + PRO_DAYS[plan] > config.maxProDays;
                return (
                  <div key={plan} className="px-offer">
                    <b className="h-pixel">{t(plan === 'week' ? 'px.shop.week' : 'px.shop.month')}</b>
                    <span className="px-price"><PxCoin size={20} /> {fmtPx(price, t.locale)} px</span>
                    <button className="btn btn-primary" disabled={!wallet || wallet.frozen || short > 0 || over} onClick={() => setBuy(plan)}>
                      <Crown /> {t('px.shop.buy')}
                    </button>
                    {short > 0 ? <span className="faint">{t('px.shop.missing', { n: fmtPx(short, t.locale) })}</span>
                      : over ? <span className="faint">{t('px.shop.stock', { days: config.maxProDays })}</span> : null}
                  </div>
                );
              })}
            </div>
            <p className="faint px-note">{t('px.shop.note', { days: config.maxProDays })}</p>
          </>
        )}
      </div>

      <h3 className="h-pixel px-sub">{t('px.shop.cosmetics')}</h3>
      <CosmeticsShop onChanged={() => load().catch(() => {})} />
      <HighlightShop onChanged={() => load().catch(() => {})} />

      <h3 className="h-pixel px-sub">{t('px.contests.title')}</h3>
      {events.length === 0 ? <p className="muted">{t('px.contests.empty')}</p> : (
        <div className="px-events">
          {events.map((e) => (
            <div key={e.id} className="panel notch px-event">
              <div className="px-event-head">
                <b className="h-pixel">{e.title}</b>
                <span className={`chip ${e.status === 'active' ? 'chip-grass' : ''}`}>{t(`px.contests.status.${e.status}`)}</span>
              </div>
              {e.description && <p className="muted px-note">{e.description}</p>}
              <div className="px-event-meta faint">
                <span><Clock className="inline-ico" /> {dateTime(e.startsAt)} — {dateTime(e.endsAt)}</span>
                <span><Trophy className="inline-ico" /> {e.prizes.map((p, i) => `${i + 1}: ${fmtPx(p, t.locale)}`).join(' · ')} px</span>
                <span>{t('px.contests.entries', { n: e.entries })}</span>
              </div>
              <div><button className="btn btn-ghost btn-sm" onClick={() => setOpenId(e.id)}>{t(e.status === 'active' ? 'px.contests.open' : 'px.contests.results')}</button></div>
            </div>
          ))}
        </div>
      )}

      <h3 className="h-pixel px-sub">{t('px.history.title')}</h3>
      {history.length === 0 ? <p className="muted">{t('px.history.empty')}</p> : (
        <div className="panel notch px-history">
          {history.map((r) => (
            <div key={r.id} className="px-row">
              <b className={r.delta > 0 ? 'px-plus' : 'px-minus'}>{r.delta > 0 ? '+' : ''}{fmtPx(r.delta, t.locale)}</b>
              <span className="px-row-label">{kindLabel(r)}</span>
              <span className="faint">{ago(r.createdAt, t)}</span>
            </div>
          ))}
        </div>
      )}

      <Modal open={!!buy} onClose={() => setBuy(null)} title={t('px.shop.confirmTitle')} width={440}>
        {buy && (
          <>
            <p className="muted" style={{ marginTop: 0 }}>
              {t('px.shop.confirmText', { price: fmtPx(buy === 'week' ? config.priceWeek : config.priceMonth, t.locale), days: PRO_DAYS[buy] })}
            </p>
            <div className="px-modal-foot">
              <button className="btn btn-ghost" onClick={() => setBuy(null)}>{t('common.cancel')}</button>
              <button className="btn btn-primary" disabled={busy} onClick={confirmBuy}>
                {busy ? <Loader2 className="spin" /> : <Crown />} {t('px.shop.buy')}
              </button>
            </div>
          </>
        )}
      </Modal>

      <Modal open={!!selected} onClose={() => setOpenId(null)} title={selected?.title} width={680}>
        {selected && <ContestBody event={selected} onChanged={() => load().catch(() => {})} />}
      </Modal>
    </div>
  );
}
