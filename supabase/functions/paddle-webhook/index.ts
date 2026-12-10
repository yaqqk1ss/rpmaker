import { createClient } from 'npm:@supabase/supabase-js@2';

const SECRET = Deno.env.get('PADDLE_WEBHOOK_SECRET');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const MAX_AGE_SEC = 60;

const HANDLED = new Set([
  'subscription.created', 'subscription.updated', 'subscription.canceled', 'transaction.completed',
  'adjustment.created', 'adjustment.updated',
]);
const PRO_STATUSES = new Set(['active', 'trialing']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESET_PRICE_IDS = new Set(['pri_01m98ynjgfpf81vz83zsahksam', 'pri_01m9dy528x2f9k520a6wm59s0a']);

const enc = new TextEncoder();

function hex(buf: ArrayBuffer) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function verifySignature(header: string | null, rawBody: string, secret: string): Promise<boolean> {
  if (!header) return false;
  let ts = '';
  const h1: string[] = [];
  for (const part of header.split(';')) {
    const [k, v] = part.split('=');
    if (k === 'ts') ts = v;
    else if (k === 'h1' && v) h1.push(v);
  }
  if (!/^\d+$/.test(ts) || !h1.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > MAX_AGE_SEC) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, enc.encode(`${ts}:${rawBody}`)));
  return h1.some((sig) => safeEqual(sig, expected));
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

interface PaddleEvent {
  event_id: string;
  event_type: string;
  occurred_at: string;
  data: {
    id: string;
    status: string;
    action?: string;
    customer_id?: string | null;
    subscription_id?: string | null;
    custom_data?: Record<string, unknown> | null;
    items?: { price?: { id?: string } }[];
  };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!SECRET || !SUPABASE_URL || !SERVICE_KEY) {
    console.error('paddle-webhook: missing PADDLE_WEBHOOK_SECRET / SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
    return json(500, { error: 'misconfigured' });
  }

  const raw = await req.text();
  if (!(await verifySignature(req.headers.get('paddle-signature'), raw, SECRET))) {
    return json(401, { error: 'invalid_signature' });
  }

  let event: PaddleEvent;
  try { event = JSON.parse(raw); } catch { return json(400, { error: 'bad_json' }); }
  if (!HANDLED.has(event.event_type)) return json(200, { ignored: event.event_type });

  const d = event.data;
  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  if (event.event_type.startsWith('adjustment.')) {
    const revokes = (d.action === 'refund' || d.action === 'chargeback') && d.status === 'approved';
    if (!revokes || !d.subscription_id) return json(200, { ignored: 'adjustment_not_actionable' });

    const { data: profile, error: readErr } = await db.from('profiles')
      .select('id, paddle_updated_at').eq('paddle_subscription_id', d.subscription_id).maybeSingle();
    if (readErr) { console.error(readErr); return json(500, { error: 'db_read' }); }
    if (!profile) return json(200, { ignored: 'unknown_subscription' });

    const { data: updated, error } = await db.from('profiles')
      .update({ plan: 'free', paddle_subscription_status: 'refunded', paddle_subscription_id: null, paddle_updated_at: event.occurred_at })
      .eq('id', profile.id)
      .or(`paddle_updated_at.is.null,paddle_updated_at.lt.${event.occurred_at}`)
      .select('id');
    if (error) { console.error(error); return json(500, { error: 'db_write' }); }
    if (updated?.length) {
      const { error: ledgerErr } = await db.from('partner_ledger').delete().eq('referred_id', profile.id).eq('kind', 'pro');
      if (ledgerErr) console.error(ledgerErr);
    }
    return json(200, { ok: true, applied: !!updated?.length, revoked: true });
  }

  const isTxn = event.event_type === 'transaction.completed';
  const subscriptionId = isTxn ? d.subscription_id : d.id;

  if (isTxn && !subscriptionId) {
    const boughtReset = (d.items ?? []).some((it) => RESET_PRICE_IDS.has(it.price?.id ?? ''));
    if (!boughtReset) return json(200, { ignored: 'not_a_subscription' });

    const cd = d.custom_data ?? {};
    const claimed = String(cd.userId ?? cd.user_id ?? '');
    const resetUserId = UUID_RE.test(claimed) ? claimed : '';
    if (!resetUserId) {
      console.warn('paddle-webhook: quota reset with no user', event.event_id);
      return json(200, { ignored: 'no_user' });
    }
    const day = new Date().toISOString().slice(0, 10);
    const { error } = await db.from('daily_quota')
      .upsert({ user_id: resetUserId, day, created: 0 }, { onConflict: 'user_id,day' });
    if (error) { console.error(error); return json(500, { error: 'db_write' }); }
    return json(200, { ok: true, reset: true });
  }
  if (!subscriptionId) return json(200, { ignored: 'not_a_subscription' });

  const cd = d.custom_data ?? {};
  const claimed = String(cd.userId ?? cd.user_id ?? '');
  let userId = UUID_RE.test(claimed) ? claimed : '';
  if (!userId) {
    const { data: row } = await db.from('profiles').select('id').eq('paddle_subscription_id', subscriptionId).maybeSingle();
    userId = row?.id ?? '';
  }
  if (!userId) {
    console.warn('paddle-webhook: no user for', event.event_type, subscriptionId, event.event_id);
    return json(200, { ignored: 'no_user' });
  }

  const { data: profile, error: readErr } = await db.from('profiles')
    .select('id, paddle_subscription_id, paddle_subscription_status, paddle_updated_at')
    .eq('id', userId).maybeSingle();
  if (readErr) { console.error(readErr); return json(500, { error: 'db_read' }); }
  if (!profile) return json(200, { ignored: 'unknown_user' });

  const status = isTxn ? 'active' : d.status;
  const plan = PRO_STATUSES.has(status) ? 'pro' : 'free';

  if (plan === 'free' && profile.paddle_subscription_id && profile.paddle_subscription_id !== subscriptionId
      && PRO_STATUSES.has(profile.paddle_subscription_status ?? '')) {
    return json(200, { ignored: 'other_subscription' });
  }

  const { data: updated, error } = await db.from('profiles')
    .update({
      plan,
      paddle_customer_id: d.customer_id ?? null,
      paddle_subscription_id: subscriptionId,
      paddle_subscription_status: status,
      paddle_updated_at: event.occurred_at,
    })
    .eq('id', userId)
    .or(`paddle_updated_at.is.null,paddle_updated_at.lt.${event.occurred_at}`)
    .select('id');
  if (error) { console.error(error); return json(500, { error: 'db_write' }); }

  return json(200, { ok: true, applied: !!updated?.length, plan });
});
