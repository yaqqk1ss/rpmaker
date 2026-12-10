import type { Environments } from '@paddle/paddle-js';
import type { Plan } from './auth';

export type Frequency = 'month' | 'year';

export interface Tier {
  name: 'Starter' | 'Pro' | 'Advanced';
  plan: Plan;
  i18nKey: string;
  priceId: { month: string; year?: string };
}

const TIERS: Record<Environments, Tier[]> = {
  sandbox: [
    { name: 'Pro', plan: 'pro', i18nKey: 'pro', priceId: { month: 'pri_01m98r045jm3eh6qzx2xwg6r8z' } },
  ],
  production: [
    { name: 'Pro', plan: 'pro', i18nKey: 'pro', priceId: { month: 'pri_01m9dy26fs8rhjjetw6jqgzh6y' } },
  ],
};

export function paidTiers(environment: Environments): Tier[] {
  return TIERS[environment];
}
