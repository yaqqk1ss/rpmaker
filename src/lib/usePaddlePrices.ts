import { useEffect, useState } from 'react';
import type { PricePreviewParams } from '@paddle/paddle-js';
import { getPaddle, paddleConfig } from './paddle';
import { paidTiers, type Tier } from './pricingTiers';

/** priceId → готовая строка от Paddle ("€2.99", "$3.49", "¥480"). Не форматируем заново. */
export type PaddlePrices = Record<string, string>;

/**
 * Локализованные цены для всех платных тарифов одним запросом (и месяц, и год).
 * country — двухбуквенный код, если его определил сервер (заголовок CDN).
 * У десктоп-приложения сервера нет, поэтому обычно country не передаётся —
 * тогда Paddle сам определяет страну по IP посетителя.
 */
export function usePaddlePrices(country?: string) {
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [prices, setPrices] = useState<PaddlePrices>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError(null);
    (async () => {
      const { environment } = paddleConfig(); // бросит, если .env не настроен
      const list = paidTiers(environment);
      if (alive) setTiers(list);
      const items = list.flatMap((t) => [t.priceId.month, t.priceId.year])
        .filter((id): id is string => !!id)
        .map((priceId) => ({ priceId, quantity: 1 }));
      if (!items.length) return {};
      const params: PricePreviewParams = {
        items,
        // никаких «OTHERS»/заглушек: только настоящий ISO-код, иначе address не отправляем
        ...(country && /^[A-Z]{2}$/.test(country) ? { address: { countryCode: country } } : {}),
      };
      const paddle = await getPaddle();
      const res = await paddle.PricePreview(params);
      return Object.fromEntries(res.data.details.lineItems.map((li) => [li.price.id, li.formattedTotals.total]));
    })()
      .then((p) => { if (alive) setPrices(p); })
      .catch((e: unknown) => {
        console.error('[paddle] price preview failed', e);
        if (alive) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [country]);

  return { tiers, prices, loading, error };
}
