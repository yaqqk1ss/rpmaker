import { supabase } from './supabaseClient';

/*
 * Партнёрка. Суммы считает сервер (server/partners.sql — partner_earned_cents), здесь только
 * показ. Ставки в тексте интерфейса — те же, что в SQL: менять в обоих местах.
 */

export const PAYOUT_MIN_CENTS = 5000; // вывод доступен от 50 €; то же число проверяет partner_request_payout()
export const RATE_SIGNUP_EUR = '0.07';
export const RATE_PRO_EUR = '1.00';

export const eur = (cents: number) => `${(cents / 100).toFixed(2)} €`;

export interface PartnerStats {
  code: string;
  /** подтвердили почту */
  signups: number;
  /** из них оформили подписку */
  pro: number;
  earnedCents: number;
  /** заявки на выплату, ещё не отмеченные выплаченными */
  requestedCents: number;
  paidCents: number;
  /** можно вывести сейчас */
  availableCents: number;
}

export interface Payout { id: string; userId: string; amountCents: number; contact: string; status: 'pending' | 'paid'; createdAt: number; paidAt?: number }

interface StatsRow { code: string; signups: number; pro: number; earned_cents: number; requested_cents: number; paid_cents: number; available_cents: number }
interface PayoutRow { id: string; user_id: string; amount_cents: number; contact: string; status: 'pending' | 'paid'; created_at: number; paid_at: number | null }

const toPayout = (r: PayoutRow): Payout => ({
  id: r.id, userId: r.user_id, amountCents: r.amount_cents, contact: r.contact, status: r.status,
  createdAt: r.created_at, paidAt: r.paid_at ?? undefined,
});

export const partnerApi = {
  async stats(): Promise<PartnerStats> {
    const { data, error } = await supabase.rpc('partner_stats');
    const r = (Array.isArray(data) ? data[0] : data) as StatsRow | undefined;
    if (error || !r) throw new Error(error?.message ?? 'no_stats');
    return {
      code: r.code, signups: r.signups, pro: r.pro, earnedCents: r.earned_cents,
      requestedCents: r.requested_cents, paidCents: r.paid_cents, availableCents: r.available_cents,
    };
  },
  /** Мои заявки (RLS: партнёр видит только свои) */
  async myPayouts(userId: string): Promise<Payout[]> {
    const { data, error } = await supabase.from('partner_payouts').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as PayoutRow[]).map(toPayout);
  },
  /** Вернёт сумму заявки в центах. Коды ошибок: below_minimum, bad_contact */
  async requestPayout(contact: string): Promise<number> {
    const { data, error } = await supabase.rpc('partner_request_payout', { p_contact: contact });
    if (error) throw new Error(/below_minimum/.test(error.message) ? 'below_minimum' : /bad_contact/.test(error.message) ? 'bad_contact' : 'failed');
    return data as number;
  },
  admin: {
    async stats(): Promise<{ code: string; total: number; confirmed: number; pro: number; earnedCents: number }[]> {
      const { data, error } = await supabase.rpc('admin_referral_stats');
      if (error) throw new Error(error.message);
      return ((data ?? []) as { code: string; total: number; confirmed: number; pro: number; earned_cents: number }[])
        .map((r) => ({ code: r.code, total: r.total, confirmed: r.confirmed, pro: r.pro, earnedCents: r.earned_cents }));
    },
    async payouts(): Promise<Payout[]> {
      const { data, error } = await supabase.from('partner_payouts').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return ((data ?? []) as PayoutRow[]).map(toPayout);
    },
    /** code = null — снять партнёрку. Ошибки: code_taken, bad_code */
    async setPartner(userId: string, code: string | null): Promise<void> {
      const { error } = await supabase.rpc('admin_set_partner', { p_user_id: userId, p_code: code });
      if (error) throw new Error(/code_taken/.test(error.message) ? 'code_taken' : /bad_code/.test(error.message) ? 'bad_code' : 'failed');
    },
    async markPaid(id: string): Promise<void> {
      const { error } = await supabase.rpc('admin_mark_payout_paid', { p_id: id });
      if (error) throw new Error(error.message);
    },
  },
};
