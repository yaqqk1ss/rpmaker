import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
const PADDLE_API_KEY = Deno.env.get('PADDLE_API_KEY');
const REFUND_DAYS = 14;
const DAY_MS = 86_400_000;
const ACTIONS = new Set(['portal', 'info', 'cancel', 'resume', 'refund']);

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });

function paddleApiBase(key: string): string | null {
  if (key.startsWith('pdl_sdbx_apikey_')) return 'https://sandbox-api.paddle.com';
  if (key.startsWith('pdl_live_apikey_')) return 'https://api.paddle.com';
  return null;
}

class PaddleError extends Error {}

interface Subscription {
  id: string;
  status: string;
  customer_id: string;
  started_at: string | null;
  first_billed_at: string | null;
  next_billed_at: string | null;
  canceled_at: string | null;
  current_billing_period: { ends_at: string } | null;
  scheduled_change: { action: string; effective_at: string } | null;
  custom_data: Record<string, unknown> | null;
}

interface Transaction { id: string; billed_at: string | null; details?: { totals?: { grand_total?: string } } }
interface Adjustment { status: string; subscription_id: string | null }

async function paddle<T>(base: string, path: string, method = 'GET', body?: unknown): Promise<T> {
  const resp = await fetch(`${base}${path}`, {
    method,
    headers: { Authorization: `Bearer ${PADDLE_API_KEY}`, 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!resp.ok) {
    console.error('paddle-portal: Paddle API error', method, path, resp.status, await resp.text());
    throw new PaddleError(path);
  }
  return (await resp.json()).data as T;
}

async function refundState(base: string, sub: Subscription) {
  const refunds = await paddle<Adjustment[]>(base, `/adjustments?action=refund&customer_id=${sub.customer_id}&per_page=50`);
  const done = refunds.some((a) => a.subscription_id === sub.id && a.status !== 'rejected');
  const start = sub.first_billed_at ?? sub.started_at;
  const until = start ? new Date(Date.parse(start) + REFUND_DAYS * DAY_MS) : null;
  const open = !refunds.length && !!until && Date.now() <= until.getTime();
  let transactionId: string | null = null;
  if (open) {
    const paid = await paddle<Transaction[]>(base, `/transactions?subscription_id=${sub.id}&status=completed&per_page=30`);
    const first = paid
      .filter((t) => Number(t.details?.totals?.grand_total ?? 0) > 0)
      .sort((a, b) => (a.billed_at ?? '').localeCompare(b.billed_at ?? ''))[0];
    transactionId = first?.id ?? null;
  }
  return { eligible: !!transactionId, done, until: open ? until!.toISOString() : null, transactionId };
}

async function describe(base: string, sub: Subscription) {
  const { transactionId: _, ...refund } = await refundState(base, sub);
  const stopping = sub.scheduled_change?.action === 'cancel';
  return {
    subscription: {
      status: sub.status,
      autoRenew: sub.status !== 'canceled' && !stopping,
      nextBilledAt: sub.next_billed_at,
      endsAt: stopping ? sub.scheduled_change!.effective_at : sub.canceled_at,
    },
    refund,
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!SUPABASE_URL || !ANON_KEY || !PADDLE_API_KEY) {
    console.error('paddle-portal: missing SUPABASE_URL / SUPABASE_ANON_KEY / PADDLE_API_KEY');
    return json(500, { error: 'misconfigured' });
  }
  const base = paddleApiBase(PADDLE_API_KEY);
  if (!base) { console.error('paddle-portal: unrecognized PADDLE_API_KEY prefix'); return json(500, { error: 'misconfigured' }); }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return json(401, { error: 'not_authenticated' });

  const db = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json(401, { error: 'not_authenticated' });

  const body = await req.json().catch(() => null);
  const action = String(body?.action ?? 'portal');
  if (!ACTIONS.has(action)) return json(400, { error: 'bad_action' });

  const { data: profile, error: readErr } = await db.from('profiles')
    .select('paddle_customer_id, paddle_subscription_id').eq('id', user.id).maybeSingle();
  if (readErr) { console.error(readErr); return json(500, { error: 'db_read' }); }
  const customerId = profile?.paddle_customer_id;
  const subscriptionId = profile?.paddle_subscription_id;

  try {
    if (action === 'portal') {
      if (!customerId) return json(400, { error: 'no_customer' });
      const session = await paddle<{ urls?: { general?: { overview?: string } } }>(
        base, `/customers/${customerId}/portal-sessions`, 'POST', { subscription_ids: subscriptionId ? [subscriptionId] : [] });
      const url = session?.urls?.general?.overview;
      if (!url) { console.error('paddle-portal: no overview url in response'); return json(502, { error: 'paddle_error' }); }
      return json(200, { url });
    }

    if (!subscriptionId) {
      return action === 'info' ? json(200, { subscription: null }) : json(400, { error: 'no_subscription' });
    }
    const path = `/subscriptions/${subscriptionId}`;
    let sub = await paddle<Subscription>(base, path);
    const owner = sub.custom_data?.userId ?? sub.custom_data?.user_id;
    if ((owner && owner !== user.id) || (customerId && sub.customer_id !== customerId)) return json(403, { error: 'not_owner' });

    if (action === 'cancel' && sub.status !== 'canceled' && sub.scheduled_change?.action !== 'cancel') {
      sub = await paddle<Subscription>(base, `${path}/cancel`, 'POST', { effective_from: 'next_billing_period' });
    }
    if (action === 'resume' && sub.scheduled_change?.action === 'cancel') {
      sub = await paddle<Subscription>(base, path, 'PATCH', { scheduled_change: null });
    }
    if (action === 'refund') {
      const { eligible, transactionId } = await refundState(base, sub);
      if (!eligible) return json(400, { error: 'refund_unavailable' });
      await paddle(base, '/adjustments', 'POST', {
        action: 'refund', type: 'full', transaction_id: transactionId, reason: 'Self-service refund within 14 days',
      });
      let cancelFailed = false;
      if (sub.status !== 'canceled') {
        try { sub = await paddle<Subscription>(base, `${path}/cancel`, 'POST', { effective_from: 'immediately' }); }
        catch { cancelFailed = true; }
      }
      return json(200, { ...(await describe(base, sub)), cancelFailed });
    }

    return json(200, await describe(base, sub));
  } catch (e) {
    if (e instanceof PaddleError) return json(502, { error: 'paddle_error' });
    console.error(e);
    return json(500, { error: 'internal' });
  }
});
