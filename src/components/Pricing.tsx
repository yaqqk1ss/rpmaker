import { useState } from 'react';
import { Check, Crown, Loader2, Sparkles } from 'lucide-react';
import { motion } from 'framer-motion';
import { FREE_PRICE, Plan, useAuth } from '../lib/auth';
import { openCheckout } from '../lib/paddle';
import type { Frequency } from '../lib/pricingTiers';
import { usePaddlePrices } from '../lib/usePaddlePrices';
import { toast } from './Toast';
import { useT } from '../i18n';
import './Pricing.css';

interface Props {
  current?: Plan;
  /** выбран бесплатный тариф */
  onChooseFree(): void;
  /** платный тариф выбран без входа — сначала регистрация, потом оплата этой цены */
  onNeedAuth?(priceId: string): void;
  /** вызывается перед открытием оплаты (например, закрыть модалку под ней) */
  onCheckout?(): void;
}

const appear = (i: number) => ({
  initial: { opacity: 0, y: 24 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.3 },
  transition: { delay: i * 0.08, duration: 0.4, ease: [0.22, 1, 0.36, 1] as const },
});

export function PricingCards({ current, onChooseFree, onNeedAuth, onCheckout }: Props) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const [frequency, setFrequency] = useState<Frequency>('month');
  const { tiers, prices, loading, error } = usePaddlePrices();
  const hasYearly = tiers.some((tier) => tier.priceId.year);

  async function subscribe(priceId: string) {
    if (!user) { onNeedAuth?.(priceId); return; }
    onCheckout?.();
    try { await openCheckout(priceId, user); } catch (e) {
      console.error('[paddle] checkout failed', e);
      toast(t('pricing.checkoutError'), 'err');
    }
  }

  return (
    <>
      {hasYearly && (
        <div className="freq-toggle" role="group" aria-label={t('pricing.billing')}>
          {(['month', 'year'] as Frequency[]).map((f) => (
            <button key={f} className={`btn btn-sm ${frequency === f ? 'btn-primary' : 'btn-ghost'}`}
              aria-pressed={frequency === f} onClick={() => setFrequency(f)}>
              {t(f === 'month' ? 'pricing.monthly' : 'pricing.yearly')}
            </button>
          ))}
        </div>
      )}
      <div className="pricing">
        <motion.article className="price-card notch" {...appear(0)}>
          <header>
            <h3 className="h-pixel">{t('pricing.free.title')}</h3>
            <div className="price"><b className="h-pixel">{FREE_PRICE}</b> <span className="muted">{t('pricing.free.per')}</span></div>
          </header>
          <ul>{t.raw<string[]>('pricing.free.perks').map((perk) => <li key={perk}><Check /> {perk}</li>)}</ul>
          <button className="btn btn-block btn-ghost" disabled={current === 'free'} onClick={onChooseFree}>
            {current === 'free' ? t('pricing.current') : t('pricing.startFree')}
          </button>
        </motion.article>

        {tiers.map((tier, i) => {
          // без годовой цены у тарифа — показываем месячную
          const priceId = (frequency === 'year' && tier.priceId.year) || tier.priceId.month;
          const per = priceId === tier.priceId.year ? t('pricing.perYear') : t(`pricing.${tier.i18nKey}.per`);
          const formatted = prices[priceId];
          const active = current === tier.plan;
          const isPro = tier.plan === 'pro';
          return (
            <motion.article key={tier.name} className={`price-card notch ${isPro ? 'pro' : ''}`} {...appear(i + 1)}>
              {isPro && <span className="price-ribbon"><Sparkles /> {t('pricing.popular')}</span>}
              <header>
                <h3 className="h-pixel">{isPro && <Crown />} {t(`pricing.${tier.i18nKey}.title`)}</h3>
                <div className="price" aria-busy={loading}>
                  <b className="h-pixel">{loading ? <Loader2 className="spin" /> : formatted ?? '—'}</b>
                  <span className="muted">{per}</span>
                </div>
              </header>
              <ul>{t.raw<string[]>(`pricing.${tier.i18nKey}.perks`).map((perk) => <li key={perk}><Check /> {perk}</li>)}</ul>
              <button className={`btn btn-block ${isPro ? 'btn-gold' : 'btn-primary'}`}
                disabled={active || loading || !formatted} onClick={() => subscribe(priceId)}>
                {active ? t('pricing.current') : t('pricing.subscribe')}
              </button>
            </motion.article>
          );
        })}
      </div>
      {error && <p className="muted price-error">{t('pricing.pricesError')}</p>}
    </>
  );
}
