import { create } from 'zustand';
import { ADMIN_EMAILS, LEGAL_VERSION } from './legal';
import { supabase } from './supabaseClient';
import { cleanRef } from './referral';
import { partnerApi } from './partner';
import { DAILY_LIMIT, PRO_PRICE, FREE_PRICE, RESET_PRICE } from './plans';

export type Plan = 'free' | 'pro';
export type Role = 'user' | 'admin';

export interface Consent {
  termsAt: number;
  termsVersion: string;
  marketing: boolean;
  marketingAt?: number;
}

export interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  plan: Plan;
  role: Role;
  banned?: boolean;
  consent: Consent;
  createdAt: number;
  referredBy?: string;
  partner?: boolean;
  partnerCode?: string;
  pxProUntil?: number;
  badge?: string;
  frame?: string;
}

interface ProfileRow {
  id: string; email: string; name: string; avatar: string | null; plan: Plan; banned: boolean;
  consent_terms_at: number; consent_terms_version: string; consent_marketing: boolean; consent_marketing_at: number | null;
  created_at: number; referred_by?: string | null; is_partner?: boolean; partner_code?: string | null; pro_px_until?: number | null;
  px_badge?: string | null; px_frame?: string | null;
}

export { DAILY_LIMIT, PRO_PRICE, FREE_PRICE, RESET_PRICE };

export const NICK_MIN = 3;
export const NICK_MAX = 20;
const NICK_RE = /^[\p{L}\p{N}][\p{L}\p{N}_.-]*$/u;
const RESERVED = ['admin', 'administrator', 'root', 'support', 'moderator', 'mod', 'rpmaker', 'system', 'staff', 'official', 'webwri', 'owner', 'help'];
const LOOKALIKE: Record<string, string> = {
  а: 'a', в: 'b', е: 'e', ё: 'e', к: 'k', м: 'm', н: 'h', о: 'o', р: 'p', с: 'c', т: 't', у: 'y', х: 'x',
  і: 'i', ї: 'i', ј: 'j', ԁ: 'd', ѕ: 's', α: 'a', ο: 'o', ρ: 'p', ν: 'v', ι: 'i', '0': 'o', '1': 'l', '3': 'e', '5': 's',
};
export function nickSkeleton(n: string) {
  return [...n.normalize('NFKC').toLowerCase()].map((c) => LOOKALIKE[c] ?? c).join('').replace(/[_.-]/g, '');
}

export type NickError = 'nickLength' | 'nickChars' | 'nickReserved' | 'nickTaken';
export async function checkNick(raw: string, exceptId?: string): Promise<{ value: string; error?: NickError }> {
  const value = raw.normalize('NFC').trim();
  const len = [...value].length;
  if (len < NICK_MIN || len > NICK_MAX) return { value, error: 'nickLength' };
  if (!NICK_RE.test(value) || /[_.-]{2,}/.test(value)) return { value, error: 'nickChars' };
  const sk = nickSkeleton(value);
  if (RESERVED.some((r) => sk === r || sk === r + 's' || /^(admin|moderator|support|rpmaker)/.test(sk))) return { value, error: 'nickReserved' };
  const { data } = await supabase.rpc('get_public_profiles');
  if ((data ?? []).some((u: { id: string; name: string }) => u.id !== exceptId && nickSkeleton(u.name) === sk)) return { value, error: 'nickTaken' };
  return { value };
}

const EMAIL_RE = /^[^\s@"'<>()[\]\\,;:]{1,64}@(?:[\p{L}\p{N}-]{1,63}\.)+[\p{L}]{2,24}$/u;
export function checkEmail(raw: string) {
  const value = raw.trim().toLowerCase();
  return { value, ok: value.length <= 254 && EMAIL_RE.test(value) };
}
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
const PASSWORD_RE = /^[A-Za-z0-9!@#$%^&*()_+\-=[\]{}|;:'",.<>/?`~\\]+$/;
export type PasswordError = 'password' | 'passwordChars';
export function checkPassword(p: string): PasswordError | null {
  if (p.length < PASSWORD_MIN || p.length > PASSWORD_MAX) return 'password';
  if (!PASSWORD_RE.test(p)) return 'passwordChars';
  if (!/[A-Za-z]/.test(p) || !/[0-9]/.test(p)) return 'password';
  return null;
}

export const RECOVERY_CODE_COUNT = 8;
const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function randomRecoveryCode(len = 10): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length]).join('');
}
export function canonRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export type AuthErrorCode =
  | NickError | PasswordError | 'email' | 'exists' | 'credentials' | 'tooMany' | 'banned' | 'terms' | 'forbidden' | 'generic' | 'resetCode' | 'refInvalid';
export class AuthError extends Error {
  constructor(public field: 'email' | 'password' | 'name' | 'form' | 'ref', public code: AuthErrorCode, public wait = 0) { super(code); }
}

function toUser(row: ProfileRow): User {
  const admin = ADMIN_EMAILS.includes(row.email);
  const px = (row.pro_px_until ?? 0) > Date.now();
  const pxOnly = px && !admin && !row.is_partner && row.plan !== 'pro';
  return {
    id: row.id, email: row.email, name: row.name, avatar: row.avatar ?? undefined,
    plan: admin || row.is_partner || px ? 'pro' : row.plan,
    pxProUntil: pxOnly ? row.pro_px_until ?? undefined : undefined,
    badge: row.px_badge ?? undefined,
    frame: row.px_frame ?? undefined,
    role: admin ? 'admin' : 'user',
    banned: row.banned,
    consent: {
      termsAt: row.consent_terms_at, termsVersion: row.consent_terms_version,
      marketing: row.consent_marketing, marketingAt: row.consent_marketing_at ?? undefined,
    },
    createdAt: row.created_at,
    referredBy: row.referred_by ?? undefined,
    partner: row.is_partner || undefined,
    partnerCode: row.partner_code ?? undefined,
  };
}

async function fetchProfile(id: string): Promise<User | null> {
  const { data } = await supabase.from('profiles').select('*').eq('id', id).maybeSingle<ProfileRow>();
  return data ? toUser(data) : null;
}

async function fetchProfileRetry(id: string): Promise<User | null> {
  for (let i = 0; i < 5; i++) {
    const u = await fetchProfile(id);
    if (u) return u;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

function mapAuthError(error: { status?: number; message: string }, fallback: AuthErrorCode): AuthError {
  if (error.status === 429) return new AuthError('form', 'tooMany');
  if (/already registered|already been registered|user already exists/i.test(error.message)) return new AuthError('email', 'exists');
  return new AuthError(fallback === 'credentials' ? 'password' : 'form', fallback);
}

export const authApi = {
  async register(name: string, emailRaw: string, password: string, opts: { terms: boolean; marketing: boolean; ref?: string }): Promise<User | 'pendingConfirmation'> {
    const nick = await checkNick(name);
    if (nick.error) throw new AuthError('name', nick.error);
    const { value: email, ok } = checkEmail(emailRaw);
    if (!ok) throw new AuthError('email', 'email');
    const pwErr = checkPassword(password);
    if (pwErr) throw new AuthError('password', pwErr);
    if (!opts.terms) throw new AuthError('form', 'terms');
    const ref = cleanRef(opts.ref);
    if (ref) {
      let exists = false;
      try { exists = await partnerApi.refExists(ref); } catch { throw new AuthError('form', 'generic'); }
      if (!exists) throw new AuthError('ref', 'refInvalid');
    }

    const now = Date.now();
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: {
        data: {
          name: nick.value,
          consent_terms_at: now,
          consent_terms_version: LEGAL_VERSION,
          consent_marketing: opts.marketing,
          consent_marketing_at: opts.marketing ? now : null,
          ref: ref || undefined,
        },
      },
    });
    if (error) throw mapAuthError(error, 'generic');
    if (!data.user) throw new AuthError('form', 'generic');
    if (data.user.identities && data.user.identities.length === 0) throw new AuthError('email', 'exists');
    if (!data.session) return 'pendingConfirmation';

    const u = await fetchProfileRetry(data.user.id);
    if (!u) throw new AuthError('form', 'generic');
    return u;
  },

  async login(emailRaw: string, password: string): Promise<User> {
    const email = emailRaw.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw mapAuthError(error, 'credentials');
    const u = await fetchProfile(data.user.id);
    if (!u) throw new AuthError('form', 'generic');
    if (u.banned) { await supabase.auth.signOut(); throw new AuthError('form', 'banned'); }
    return u;
  },

  async update(id: string, patch: Partial<Pick<User, 'name' | 'avatar' | 'plan'>>): Promise<User> {
    const next: Record<string, unknown> = {};
    if (patch.name !== undefined) {
      const nick = await checkNick(patch.name, id);
      if (nick.error) throw new AuthError('name', nick.error);
      next.name = nick.value;
    }
    if (patch.avatar !== undefined) {
      if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(patch.avatar) || patch.avatar.length > 400_000) {
        throw new AuthError('form', 'generic');
      }
      next.avatar = patch.avatar;
    }
    if (patch.plan !== undefined) {
      const { error } = await supabase.rpc('self_set_plan', { p_plan: patch.plan });
      if (error) throw new AuthError('form', 'generic');
    }
    if (Object.keys(next).length) {
      const { error } = await supabase.from('profiles').update(next).eq('id', id);
      if (error) throw new AuthError('form', 'generic');
    }
    const u = await fetchProfile(id);
    if (!u) throw new AuthError('form', 'generic');
    return u;
  },

  async consent(id: string, c: { terms?: boolean; marketing?: boolean }): Promise<User> {
    const now = Date.now();
    const patch: Record<string, unknown> = {};
    if (c.terms) { patch.consent_terms_at = now; patch.consent_terms_version = LEGAL_VERSION; }
    if (c.marketing !== undefined) { patch.consent_marketing = c.marketing; patch.consent_marketing_at = now; }
    const { error } = await supabase.from('profiles').update(patch).eq('id', id);
    if (error) throw new AuthError('form', 'generic');
    const u = await fetchProfile(id);
    if (!u) throw new AuthError('form', 'generic');
    return u;
  },

  async deleteAccount(id: string, password: string): Promise<void> {
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email;
    if (!email || data.user!.id !== id) throw new AuthError('form', 'generic');
    const { error: pwError } = await supabase.auth.signInWithPassword({ email, password });
    if (pwError) throw mapAuthError(pwError, 'credentials');
    const { error } = await supabase.rpc('self_delete_account');
    if (error) throw new AuthError('form', 'generic');
    await supabase.auth.signOut();
  },

  async generateRecoveryCodes(id: string, password: string): Promise<string[]> {
    const { data } = await supabase.auth.getUser();
    const email = data.user?.email;
    if (!email || data.user!.id !== id) throw new AuthError('form', 'generic');
    const { error: pwError } = await supabase.auth.signInWithPassword({ email, password });
    if (pwError) throw mapAuthError(pwError, 'credentials');
    const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () => randomRecoveryCode());
    const { error } = await supabase.rpc('self_set_recovery_codes', { p_codes: codes.map(canonRecoveryCode) });
    if (error) throw new AuthError('form', 'generic');
    return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
  },

  async resetPasswordWithCode(emailRaw: string, code: string, newPassword: string): Promise<void> {
    const email = emailRaw.trim().toLowerCase();
    const pwErr = checkPassword(newPassword);
    if (pwErr) throw new AuthError('password', pwErr);
    const { data, error } = await supabase.functions.invoke<{ ok?: boolean }>('reset-password', {
      body: { email, code: canonRecoveryCode(code), newPassword },
    });
    if (error || !data?.ok) throw new AuthError('form', 'resetCode');
  },

  async publicProfile(id: string): Promise<{ id: string; name: string; avatar?: string; plan: Plan; role: Role; createdAt: number; partner?: boolean; badge?: string; frame?: string } | null> {
    const { data: rows } = await supabase.rpc('get_public_profiles', { p_ids: [id] });
    const data = (rows ?? [])[0] as { id: string; name: string; avatar: string | null; plan: Plan; banned: boolean; created_at: number; is_partner?: boolean; badge?: string | null; frame?: string | null } | undefined;
    if (!data || data.banned) return null;
    return { id: data.id, name: data.name, avatar: data.avatar ?? undefined, plan: data.plan, role: 'user', createdAt: data.created_at, partner: data.is_partner || undefined, badge: data.badge ?? undefined, frame: data.frame ?? undefined };
  },

  admin: {
    async list(): Promise<User[]> {
      const { data, error } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
      if (error) throw new AuthError('form', 'forbidden');
      return (data ?? []).map(toUser as (r: unknown) => User);
    },
    async set(id: string, patch: Partial<Pick<User, 'plan' | 'banned'>>): Promise<User> {
      const { error } = await supabase.rpc('admin_set_profile', { p_user_id: id, p_plan: patch.plan ?? null, p_banned: patch.banned ?? null });
      if (error) throw new AuthError('form', 'forbidden');
      const u = await fetchProfile(id);
      if (!u) throw new AuthError('form', 'generic');
      return u;
    },
    async remove(id: string): Promise<void> {
      const { error } = await supabase.rpc('admin_remove_user', { p_user_id: id });
      if (error) throw new AuthError('form', 'forbidden');
    },
  },
};

interface AuthState {
  user: User | null;
  loading: boolean;
  setUser(u: User | null): void;
  logout(): Promise<void>;
  update(patch: Partial<Pick<User, 'name' | 'avatar' | 'plan'>>): Promise<void>;
  consent(c: { terms?: boolean; marketing?: boolean }): Promise<void>;
}

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  loading: true,
  setUser(u) { set({ user: u }); },
  async logout() { await supabase.auth.signOut(); set({ user: null }); },
  async update(patch) {
    const u = get().user;
    if (!u) return;
    set({ user: await authApi.update(u.id, patch) });
  },
  async consent(c) {
    const u = get().user;
    if (!u) return;
    set({ user: await authApi.consent(u.id, c) });
  },
}));

supabase.auth.getSession().then(async ({ data }) => {
  const u = data.session ? await fetchProfile(data.session.user.id) : null;
  useAuth.setState({ user: u && !u.banned ? u : null, loading: false });
});
supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'SIGNED_OUT' || !session) { useAuth.setState({ user: null, loading: false }); return; }
  fetchProfile(session.user.id).then((u) => useAuth.setState({ user: u && !u.banned ? u : null, loading: false }));
});

export const isAdmin = (u: Pick<User, 'role'> | null | undefined) => u?.role === 'admin';
export const needsTerms = (u: User | null) => !!u && u.consent.termsVersion !== LEGAL_VERSION;

let quotaCache: { userId: string; day: string; created: number } | null = null;
const todayKey = () => new Date().toISOString().slice(0, 10);

export async function loadQuota(userId: string) {
  const day = todayKey();
  const { data } = await supabase.from('daily_quota').select('created').eq('user_id', userId).eq('day', day).maybeSingle<{ created: number }>();
  quotaCache = { userId, day, created: data?.created ?? 0 };
}

export function createdToday(userId: string): number {
  return quotaCache && quotaCache.userId === userId && quotaCache.day === todayKey() ? quotaCache.created : 0;
}
export function canCreate(user: User): boolean { return createdToday(user.id) < DAILY_LIMIT[user.plan]; }
export function recordCreate(userId: string) {
  if (quotaCache && quotaCache.userId === userId && quotaCache.day === todayKey()) quotaCache.created++;
  else quotaCache = { userId, day: todayKey(), created: 1 };
}
