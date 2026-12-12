import { supabase } from './supabaseClient';

import { PAYOUT_MIN_CENTS } from './plans';
export { PAYOUT_MIN_CENTS };

export const eur = (cents: number) => `${(cents / 100).toFixed(2)} €`;

export interface PartnerStats {
  code: string;
  signups: number;
  pro: number;
  earnedCents: number;
  requestedCents: number;
  paidCents: number;
  availableCents: number;
  signupRateCents: number;
  proRateCents: number;
  closing: boolean;
}

export interface Payout {
  id: string; userId: string; amountCents: number; contact: string; status: 'pending' | 'paid';
  createdAt: number; paidAt?: number; closesPartnership: boolean;
}

interface StatsRow {
  code: string; signups: number; pro: number; earned_cents: number; requested_cents: number; paid_cents: number; available_cents: number;
  signup_rate_cents: number; pro_rate_cents: number; closing: boolean;
}
interface PayoutRow {
  id: string; user_id: string; amount_cents: number; contact: string; status: 'pending' | 'paid'; created_at: number; paid_at: number | null;
  closes_partnership?: boolean;
}

const toPayout = (r: PayoutRow): Payout => ({
  id: r.id, userId: r.user_id, amountCents: r.amount_cents, contact: r.contact, status: r.status,
  createdAt: r.created_at, paidAt: r.paid_at ?? undefined, closesPartnership: !!r.closes_partnership,
});

export function eurToCents(raw: string): number | null {
  const n = Number(raw.trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 1000) return null;
  return Math.round(n * 100);
}

export const partnerApi = {
  async stats(): Promise<PartnerStats> {
    const { data, error } = await supabase.rpc('partner_stats');
    const r = (Array.isArray(data) ? data[0] : data) as StatsRow | undefined;
    if (error || !r) throw new Error(error?.message ?? 'no_stats');
    return {
      code: r.code, signups: r.signups, pro: r.pro, earnedCents: r.earned_cents,
      requestedCents: r.requested_cents, paidCents: r.paid_cents, availableCents: r.available_cents,
      signupRateCents: r.signup_rate_cents, proRateCents: r.pro_rate_cents, closing: !!r.closing,
    };
  },
  async codeExists(code: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('partner_code_exists', { p_code: code });
    if (error) throw new Error(error.message);
    return data === true;
  },
  async refExists(code: string): Promise<boolean> {
    const { data, error } = await supabase.rpc('ref_code_exists', { p_code: code });
    if (!error) return data === true;
    return partnerApi.codeExists(code);
  },
  async quit(): Promise<void> {
    const { error } = await supabase.rpc('partner_quit');
    if (error) throw new Error(/has_balance/.test(error.message) ? 'has_balance' : /already_closing/.test(error.message) ? 'already_closing' : 'failed');
  },
  async myPayouts(userId: string): Promise<Payout[]> {
    const { data, error } = await supabase.from('partner_payouts').select('*').eq('user_id', userId).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return ((data ?? []) as PayoutRow[]).map(toPayout);
  },
  async requestPayout(contact: string, close = false): Promise<number> {
    const { data, error } = await supabase.rpc('partner_request_payout', { p_contact: contact, p_close: close });
    if (error) {
      const m = error.message;
      throw new Error(/below_minimum/.test(m) ? 'below_minimum' : /bad_contact/.test(m) ? 'bad_contact' : /already_closing/.test(m) ? 'already_closing' : 'failed');
    }
    return data as number;
  },
  admin: {
    async stats(): Promise<{ code: string; total: number; confirmed: number; pro: number; earnedCents: number }[]> {
      const { data, error } = await supabase.rpc('admin_referral_stats');
      if (error) throw new Error(error.message);
      return ((data ?? []) as { code: string; total: number; confirmed: number; pro: number; earned_cents: number }[])
        .map((r) => ({ code: r.code, total: r.total, confirmed: r.confirmed, pro: r.pro, earnedCents: r.earned_cents }));
    },
    async rates(): Promise<{ signupCents: number; proCents: number }> {
      const { data, error } = await supabase.from('partner_settings').select('signup_cents, pro_cents').eq('id', true).single();
      if (error || !data) throw new Error(error?.message ?? 'no_rates');
      return { signupCents: data.signup_cents as number, proCents: data.pro_cents as number };
    },
    async setRates(signupCents: number, proCents: number): Promise<void> {
      const { error } = await supabase.rpc('admin_set_rates', { p_signup_cents: signupCents, p_pro_cents: proCents });
      if (error) throw new Error(/bad_rate/.test(error.message) ? 'bad_rate' : 'failed');
    },
    async payouts(): Promise<Payout[]> {
      const { data, error } = await supabase.from('partner_payouts').select('*').order('created_at', { ascending: false });
      if (error) throw new Error(error.message);
      return ((data ?? []) as PayoutRow[]).map(toPayout);
    },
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
