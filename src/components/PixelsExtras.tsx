import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, Loader2, Shirt, Sparkles, UserPlus } from 'lucide-react';
import { Avatar } from './Avatar';
import { PixelIcon } from './Cosmetics';
import { PxCoin } from './PxCoin';
import { RefreshButton } from './RefreshButton';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { copyText } from '../lib/clipboard';
import { isVisible, usePacks } from '../lib/packs';
import { ACHIEVEMENTS, fmtPx, InviteInfo, pxApi, pxCode, rewardOf, ShopItem, usePx } from '../lib/pixels';
import { refLink } from '../lib/referral';
import { useT } from '../i18n';

const HOUR = 3600000;

export function AchievementsCard() {
  const t = useT();
  const done = usePx((s) => s.achievements);
  const config = usePx((s) => s.config);
  return (
    <div className="panel notch px-card">
      <div className="px-ach">
        {ACHIEVEMENTS.map((key) => {
          const ok = done.has(key);
          const soon = key === 'first_collab' && !ok;
          return (
            <div key={key} className={`px-ach-row${ok ? ' px-ach-done' : ''}`}>
              <span className="px-ach-mark">{ok ? <Check /> : <i />}</span>
              <span className="px-ach-text">
                <b>{t(`px.ach.${key}`)}</b>
                <span className="faint">{t(`px.ach.${key}Hint`)}</span>
              </span>
              <span className="px-price">{soon ? <span className="chip">{t('px.ach.soon')}</span> : <><PxCoin size={16} /> +{fmtPx(rewardOf(config, key), t.locale)}</>}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function InviteCard() {
  const t = useT();
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try { setInfo(await pxApi.invite()); } catch (ex) { setFailed(true); throw ex; }
  }, []);
  useEffect(() => { load().catch(() => {}); }, [load]);

  const link = info ? refLink(info.code) : '';
  return (
    <div className="panel notch px-card">
      {failed && !info ? <><p className="muted px-note">{t('px.loadFail')}</p><RefreshButton onRefresh={load} /></> : (
        <>
          <p className="muted px-note">{t('px.invite.text', { n: info ? fmtPx(info.reward, t.locale) : '…' })}</p>
          <div className="px-invite-link">
            <input className="input" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label={t('px.invite.link')} />
            <button className="btn btn-primary" disabled={!link} onClick={async () => {
              const ok = await copyText(link);
              toast(ok ? t('px.invite.copied') : t('partner.copyFail'), ok ? 'ok' : 'err');
            }}>
              <Copy /> {t('partner.copy')}
            </button>
          </div>
          {info && <span className="faint px-note"><UserPlus className="inline-ico" /> {t('px.invite.stats', { invited: info.invited, rewarded: info.rewarded, cap: info.cap })}</span>}
        </>
      )}
    </div>
  );
}

export function CosmeticsShop({ onChanged }: { onChanged(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const wallet = usePx((s) => s.wallet);
  const shop = usePx((s) => s.shop);
  const owned = usePx((s) => s.inventory);
  const refresh = usePx((s) => s.refresh);
  const [busy, setBusy] = useState<string | null>(null);

  const equippedOf = (it: ShopItem) => (it.kind === 'badge' ? user.badge : user.frame) === it.id;
  const items = useMemo(() => shop.filter((i) => i.active || owned.has(i.id)), [shop, owned]);

  async function act(it: ShopItem, kind: 'buy' | 'equip' | 'unequip') {
    if (busy) return;
    setBusy(it.id);
    try {
      if (kind === 'buy') {
        await pxApi.buyItem(it.id);
        await pxApi.equip(it.kind, it.id);
        toast(t('px.shop.itemBought', { name: t(`px.items.${it.id}`) }), 'ok');
      } else {
        await pxApi.equip(it.kind, kind === 'equip' ? it.id : null);
      }
      await Promise.all([refresh(), useAuth.getState().update({})]);
      onChanged();
    } catch (ex) {
      toast(t(`px.err.${pxCode(ex)}`), 'err');
      refresh().catch(() => {});
    } finally { setBusy(null); }
  }

  if (items.length === 0) return <p className="muted">{t('px.shop.noItems')}</p>;
  return (
    <>
      {(['badge', 'frame'] as const).map((kind) => (
        <div key={kind} className="panel notch px-card">
          <b className="h-pixel px-kind"><Shirt className="inline-ico" /> {t(kind === 'badge' ? 'px.shop.badges' : 'px.shop.frames')}</b>
          <div className="px-items">
            {items.filter((i) => i.kind === kind).map((it) => {
              const have = owned.has(it.id);
              const on = equippedOf(it);
              const short = wallet ? it.price - wallet.balance : it.price;
              return (
                <div key={it.id} className={`px-item${on ? ' px-item-on' : ''}`}>
                  <span className="px-item-preview">
                    {kind === 'badge' ? <PixelIcon id={it.id} size={36} /> : <Avatar user={{ ...user, frame: it.id }} size={36} />}
                  </span>
                  <b>{t(`px.items.${it.id}`)}</b>
                  {have ? (
                    <button className={`btn btn-sm ${on ? 'btn-lapis' : 'btn-ghost'}`} disabled={busy === it.id} onClick={() => act(it, on ? 'unequip' : 'equip')}>
                      {busy === it.id ? <Loader2 className="spin" /> : on ? <Check /> : null} {t(on ? 'px.shop.worn' : 'px.shop.wear')}
                    </button>
                  ) : (
                    <button className="btn btn-sm btn-primary" disabled={busy === it.id || !wallet || wallet.frozen || short > 0} onClick={() => act(it, 'buy')}
                      title={short > 0 ? t('px.shop.missing', { n: fmtPx(short, t.locale) }) : undefined}>
                      {busy === it.id ? <Loader2 className="spin" /> : <PxCoin size={14} />} {fmtPx(it.price, t.locale)}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

export function HighlightShop({ onChanged }: { onChanged(): void }) {
  const t = useT();
  const wallet = usePx((s) => s.wallet);
  const config = usePx((s) => s.config);
  const refresh = usePx((s) => s.refresh);
  const packs = usePacks((s) => s.packs);
  const eligible = useMemo(() => packs.filter((p) => isVisible(p) && !p.locked), [packs]);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!eligible.some((p) => p.id === pick)) setPick(eligible[0]?.id ?? ''); }, [eligible, pick]);

  const selected = eligible.find((p) => p.id === pick);
  const now = Date.now();
  const left = selected?.highlightUntil && selected.highlightUntil > now ? selected.highlightUntil - now : 0;
  const over = left + 24 * HOUR > config.maxHighlightHours * HOUR;
  const short = wallet ? config.priceHighlight - wallet.balance : config.priceHighlight;

  async function buy() {
    if (!pick || busy) return;
    setBusy(true);
    try {
      const until = await pxApi.highlight(pick);
      await Promise.all([refresh(), usePacks.getState().refresh()]);
      toast(t('px.highlight.done', { date: new Date(until).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' }) }), 'ok');
      onChanged();
    } catch (ex) {
      toast(t(`px.err.${pxCode(ex)}`), 'err');
      refresh().catch(() => {});
    } finally { setBusy(false); }
  }

  return (
    <div className="panel notch px-card">
      <b className="h-pixel px-kind"><Sparkles className="inline-ico" /> {t('px.highlight.title')}</b>
      <p className="muted px-note">{t('px.highlight.text', { hours: config.maxHighlightHours })}</p>
      {eligible.length === 0 ? <p className="faint px-note">{t('px.highlight.noPacks')}</p> : (
        <div className="px-enter">
          <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t('px.highlight.pick')}>
            {eligible.map((p) => <option key={p.id} value={p.id}>{p.name || t('common.untitled')}{p.highlightUntil && p.highlightUntil > now ? ` ✦` : ''}</option>)}
          </select>
          <button className="btn btn-gold" disabled={!pick || busy || !wallet || wallet.frozen || short > 0 || over} onClick={buy}>
            {busy ? <Loader2 className="spin" /> : <Sparkles />} {t('px.highlight.buy', { n: fmtPx(config.priceHighlight, t.locale) })}
          </button>
        </div>
      )}
      {left > 0 && <span className="chip chip-gold" style={{ justifySelf: 'start' }}><Sparkles /> {t('px.highlight.until', { date: new Date(selected!.highlightUntil!).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' }) })}</span>}
      {short > 0 && <span className="faint px-note">{t('px.shop.missing', { n: fmtPx(short, t.locale) })}</span>}
      {over && <span className="faint px-note">{t('px.highlight.stock', { hours: config.maxHighlightHours })}</span>}
    </div>
  );
}
