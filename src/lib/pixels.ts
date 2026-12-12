import { create } from 'zustand';
import { supabase } from './supabaseClient';

export type ProPlan = 'week' | 'month';

export interface PxWallet {
  balance: number;
  frozen: boolean;
  streak: number;
  claimedToday: boolean;
  proUntil: number;
}

export interface PxConfig {
  priceWeek: number;
  priceMonth: number;
  maxProDays: number;
  dailyReward: number;
  streakLen: number;
  streakBonus: number;
  voteReward: number;
  voteCap: number;
  voterMinAgeDays: number;
}

export interface PxLedgerRow {
  id: number;
  userId: string;
  delta: number;
  balanceAfter: number;
  kind: string;
  reason: string;
  actor?: string;
  createdAt: number;
}

export type EventStatus = 'active' | 'closed' | 'cancelled';

export interface PxEvent {
  id: string;
  title: string;
  description: string;
  startsAt: number;
  endsAt: number;
  prizes: number[];
  minEntries: number;
  status: EventStatus;
  note: string;
  entries: number;
  myPack?: string;
  myVotes: number;
}

export interface PxEntry {
  userId: string;
  userName: string;
  packId: string;
  packName: string;
  icon?: string;
  votes: number;
  myVote: boolean;
  mine: boolean;
  disqualified: boolean;
}

export interface PxWinner {
  id: string;
  eventId: string;
  place: number;
  userId: string;
  packId?: string;
  votes: number;
  prize: number;
  status: 'pending' | 'paid' | 'rejected';
}

export const CONFIG_DEFAULTS: PxConfig = {
  priceWeek: 900, priceMonth: 3000, maxProDays: 60, dailyReward: 5, streakLen: 7, streakBonus: 50,
  voteReward: 2, voteCap: 5, voterMinAgeDays: 3,
};

export const PRO_DAYS: Record<ProPlan, number> = { week: 7, month: 30 };

export const fmtPx = (n: number, locale?: string) => n.toLocaleString(locale);

const KNOWN = [
  'not_authenticated', 'forbidden', 'frozen', 'insufficient', 'not_confirmed', 'already_claimed', 'already_pro', 'stock_limit', 'bad_plan', 'bad_ref',
  'event_closed', 'bad_pack', 'pack_not_eligible', 'disqualified', 'has_votes', 'account_too_new', 'own_entry', 'no_entry', 'vote_limit',
  'already_voted', 'bad_amount', 'reason_required', 'no_user', 'bad_audience', 'bad_config', 'bad_event', 'bad_prizes', 'event_not_editable',
  'winner_not_pending',
] as const;
export type PxError = (typeof KNOWN)[number] | 'failed';

export function pxError(error: { message?: string } | null | undefined): PxError {
  const m = error?.message ?? '';
  return KNOWN.find((k) => m.includes(k)) ?? 'failed';
}

class PxFail extends Error {
  constructor(public code: PxError) { super(code); }
}
export const pxCode = (ex: unknown): PxError => (ex instanceof PxFail ? ex.code : 'failed');
const check = (error: { message?: string } | null) => { if (error) throw new PxFail(pxError(error)); };
const one = <T>(data: unknown): T | undefined => (Array.isArray(data) ? data[0] : data) as T | undefined;
const randomRef = () => crypto.randomUUID().replace(/-/g, '');

interface WalletRow { balance: number; frozen: boolean; streak: number; claimed_today: boolean; pro_px_until: number }
interface ConfigRow {
  price_week: number; price_month: number; max_pro_days: number; daily_reward: number; streak_len: number; streak_bonus: number;
  vote_reward: number; vote_cap: number; voter_min_age_days: number;
}
interface LedgerRow {
  id: number; user_id: string; delta: number; balance_after: number; kind: string; reason: string; actor: string | null; created_at: number;
}
interface EventRow {
  id: string; title: string; description: string; starts_at: number; ends_at: number; prizes: number[]; min_entries: number;
  status: EventStatus; note: string; entries: number; my_pack: string | null; my_votes: number;
}
interface EntryRow {
  user_id: string; user_name: string; pack_id: string; pack_name: string; icon: string | null; votes: number; my_vote: boolean; mine: boolean;
  disqualified: boolean;
}
interface WinnerRow {
  id: string; event_id: string; place: number; user_id: string; pack_id: string | null; votes: number; prize: number; status: PxWinner['status'];
}

const toLedger = (r: LedgerRow): PxLedgerRow => ({
  id: r.id, userId: r.user_id, delta: Number(r.delta), balanceAfter: Number(r.balance_after), kind: r.kind, reason: r.reason,
  actor: r.actor ?? undefined, createdAt: Number(r.created_at),
});
const toEvent = (r: EventRow): PxEvent => ({
  id: r.id, title: r.title, description: r.description, startsAt: Number(r.starts_at), endsAt: Number(r.ends_at), prizes: r.prizes,
  minEntries: r.min_entries, status: r.status, note: r.note, entries: r.entries, myPack: r.my_pack ?? undefined, myVotes: r.my_votes,
});
const toWinner = (r: WinnerRow): PxWinner => ({
  id: r.id, eventId: r.event_id, place: r.place, userId: r.user_id, packId: r.pack_id ?? undefined, votes: r.votes, prize: r.prize, status: r.status,
});

export const pxApi = {
  async me(): Promise<PxWallet> {
    const { data, error } = await supabase.rpc('px_me');
    check(error);
    const r = one<WalletRow>(data);
    if (!r) throw new PxFail('failed');
    return { balance: Number(r.balance), frozen: r.frozen, streak: r.streak, claimedToday: r.claimed_today, proUntil: Number(r.pro_px_until) };
  },
  async config(): Promise<PxConfig> {
    const { data, error } = await supabase.from('px_config').select('*').eq('id', true).maybeSingle<ConfigRow>();
    if (error || !data) return CONFIG_DEFAULTS;
    return {
      priceWeek: data.price_week, priceMonth: data.price_month, maxProDays: data.max_pro_days, dailyReward: data.daily_reward,
      streakLen: data.streak_len, streakBonus: data.streak_bonus, voteReward: data.vote_reward, voteCap: data.vote_cap,
      voterMinAgeDays: data.voter_min_age_days,
    };
  },
  async claimDaily(): Promise<{ reward: number; streak: number; balance: number }> {
    const { data, error } = await supabase.rpc('px_claim_daily');
    check(error);
    const r = one<{ reward: number; streak: number; balance: number }>(data);
    if (!r) throw new PxFail('failed');
    return { reward: r.reward, streak: r.streak, balance: Number(r.balance) };
  },
  async buyPro(plan: ProPlan): Promise<{ balance: number; proUntil: number }> {
    const { data, error } = await supabase.rpc('px_buy_pro', { p_plan: plan, p_ref: randomRef() });
    check(error);
    const r = one<{ balance: number; pro_px_until: number }>(data);
    if (!r) throw new PxFail('failed');
    return { balance: Number(r.balance), proUntil: Number(r.pro_px_until) };
  },
  async history(userId: string, limit = 30): Promise<PxLedgerRow[]> {
    const { data, error } = await supabase.from('px_ledger').select('*').eq('user_id', userId).order('id', { ascending: false }).limit(limit);
    check(error);
    return ((data ?? []) as LedgerRow[]).map(toLedger);
  },
  async events(): Promise<PxEvent[]> {
    const { data, error } = await supabase.rpc('px_events_overview');
    check(error);
    return ((data ?? []) as EventRow[]).map(toEvent);
  },
  async board(eventId: string): Promise<PxEntry[]> {
    const { data, error } = await supabase.rpc('px_event_board', { p_event: eventId });
    check(error);
    return ((data ?? []) as EntryRow[]).map((r) => ({
      userId: r.user_id, userName: r.user_name, packId: r.pack_id, packName: r.pack_name, icon: r.icon ?? undefined,
      votes: r.votes, myVote: r.my_vote, mine: r.mine, disqualified: r.disqualified,
    }));
  },
  async winners(eventId: string): Promise<PxWinner[]> {
    const { data, error } = await supabase.from('px_event_winners').select('*').eq('event_id', eventId).order('place');
    check(error);
    return ((data ?? []) as WinnerRow[]).map(toWinner);
  },
  async enter(eventId: string, packId: string): Promise<void> {
    const { error } = await supabase.rpc('px_event_enter', { p_event: eventId, p_pack: packId });
    check(error);
  },
  async vote(eventId: string, entryUser: string): Promise<number> {
    const { data, error } = await supabase.rpc('px_event_vote', { p_event: eventId, p_entry_user: entryUser });
    check(error);
    return Number(data);
  },
  admin: {
    async wallets(): Promise<{ userId: string; balance: number; frozen: boolean; streak: number; updatedAt: number }[]> {
      const { data, error } = await supabase.from('px_wallets').select('user_id, balance, frozen, streak, updated_at');
      check(error);
      return ((data ?? []) as { user_id: string; balance: number; frozen: boolean; streak: number; updated_at: number }[]).map((r) => ({
        userId: r.user_id, balance: Number(r.balance), frozen: r.frozen, streak: r.streak, updatedAt: Number(r.updated_at),
      }));
    },
    async ledger(limit = 100): Promise<PxLedgerRow[]> {
      const { data, error } = await supabase.from('px_ledger').select('*').order('id', { ascending: false }).limit(limit);
      check(error);
      return ((data ?? []) as LedgerRow[]).map(toLedger);
    },
    async adjust(userId: string, delta: number, reason: string): Promise<number> {
      const { data, error } = await supabase.rpc('admin_px_adjust', { p_user: userId, p_delta: delta, p_reason: reason, p_ref: null });
      check(error);
      return Number(data);
    },
    async reset(userId: string, reason: string): Promise<void> {
      const { error } = await supabase.rpc('admin_px_reset', { p_user: userId, p_reason: reason });
      check(error);
    },
    async freeze(userId: string, frozen: boolean): Promise<void> {
      const { error } = await supabase.rpc('admin_px_freeze', { p_user: userId, p_frozen: frozen });
      check(error);
    },
    async bulk(audience: 'all' | 'active7' | 'pro', amount: number, reason: string): Promise<number> {
      const { data, error } = await supabase.rpc('admin_px_bulk_grant', { p_audience: audience, p_amount: amount, p_reason: reason, p_ref: randomRef() });
      check(error);
      return Number(data);
    },
    async setConfig(c: PxConfig): Promise<void> {
      const { error } = await supabase.rpc('admin_px_set_config', {
        p_price_week: c.priceWeek, p_price_month: c.priceMonth, p_max_pro_days: c.maxProDays, p_daily_reward: c.dailyReward,
        p_streak_len: c.streakLen, p_streak_bonus: c.streakBonus, p_vote_reward: c.voteReward, p_vote_cap: c.voteCap,
        p_voter_min_age_days: c.voterMinAgeDays,
      });
      check(error);
    },
    async saveEvent(e: { id?: string; title: string; description: string; startsAt: number; endsAt: number; prizes: number[]; minEntries: number }): Promise<string> {
      const { data, error } = await supabase.rpc('admin_event_save', {
        p_id: e.id ?? null, p_title: e.title, p_description: e.description, p_starts: e.startsAt, p_ends: e.endsAt, p_prizes: e.prizes, p_min_entries: e.minEntries,
      });
      check(error);
      return data as string;
    },
    async closeEvent(id: string): Promise<number> {
      const { data, error } = await supabase.rpc('admin_event_close', { p_id: id });
      check(error);
      return Number(data);
    },
    async cancelEvent(id: string): Promise<void> {
      const { error } = await supabase.rpc('admin_event_cancel', { p_id: id });
      check(error);
    },
    async pendingWinners(): Promise<PxWinner[]> {
      const { data, error } = await supabase.from('px_event_winners').select('*').eq('status', 'pending').order('event_id').order('place');
      check(error);
      return ((data ?? []) as WinnerRow[]).map(toWinner);
    },
    async decideWinner(id: string, approve: boolean): Promise<void> {
      const { error } = await supabase.rpc('admin_winner_decide', { p_id: id, p_approve: approve });
      check(error);
    },
    async disqualify(eventId: string, userId: string, value: boolean): Promise<void> {
      const { error } = await supabase.rpc('admin_entry_disqualify', { p_event: eventId, p_user: userId, p_value: value });
      check(error);
    },
  },
};

interface PxState {
  wallet: PxWallet | null;
  config: PxConfig;
  refresh(): Promise<void>;
}

export const usePx = create<PxState>((set) => ({
  wallet: null,
  config: CONFIG_DEFAULTS,
  async refresh() {
    const [wallet, config] = await Promise.all([pxApi.me(), pxApi.config()]);
    set({ wallet, config });
  },
}));
