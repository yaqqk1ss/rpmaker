import type { Environments } from '@paddle/paddle-js';
import type { Plan } from './auth';

/*
 * Платные тарифы. Чтобы добавить тариф или годовую цену — допиши сюда
 * ID цены из Paddle (Catalog → Products → цена, pri_…). ID в sandbox и в
 * production разные, поэтому они разложены по окружениям.
 *
 * Название, описание и список возможностей берутся из словарей
 * (src/i18n/*.ts → pricing.<i18nKey>.title / per / perks), т.к. сайт на 3 языках.
 * Цена на карточке — только из Paddle (formattedTotals), здесь её нет.
 */

export type Frequency = 'month' | 'year';

export interface Tier {
  name: 'Starter' | 'Pro' | 'Advanced';
  /** какой тариф в профиле открывает эта подписка */
  plan: Plan;
  /** ключ в словарях: pricing.<i18nKey>.* */
  i18nKey: string;
  /** year можно не указывать — тогда переключатель «месяц/год» не показывается */
  priceId: { month: string; year?: string };
}

const TIERS: Record<Environments, Tier[]> = {
  sandbox: [
    { name: 'Pro', plan: 'pro', i18nKey: 'pro', priceId: { month: 'pri_01m98r045jm3eh6qzx2xwg6r8z' } },
  ],
  production: [
    // { name: 'Pro', plan: 'pro', i18nKey: 'pro', priceId: { month: 'pri_…live…' } },
  ],
};

export function paidTiers(environment: Environments): Tier[] {
  return TIERS[environment];
}
