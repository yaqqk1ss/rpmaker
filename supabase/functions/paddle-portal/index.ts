// Supabase Edge Function: ссылка на Customer Portal Paddle («Управление подпиской» в профиле) —
// там отмена, смена способа оплаты, история счетов. UI Paddle, своего экрана не делаем.
//
// Секреты:
//   PADDLE_API_KEY — серверный ключ Paddle (pdl_sdbx_apikey_… в sandbox, pdl_live_apikey_… в live;
//                    окружение определяется по этому префиксу, отдельно задавать не нужно).
//   SUPABASE_URL, SUPABASE_ANON_KEY — подставляются Supabase автоматически.
// Деплой: supabase functions deploy paddle-portal
// (по умолчанию, БЕЗ --no-verify-jwt — вызывающий обязан быть вошедшим пользователем).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
const PADDLE_API_KEY = Deno.env.get('PADDLE_API_KEY');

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

  // анонимный ключ + JWT вызывающего — читаем profiles так же, как обычный клиент (через RLS),
  // поэтому customer_id берётся только из СВОЕЙ строки, не из входных данных запроса
  const db = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } });
  const { data: { user } } = await db.auth.getUser();
  if (!user) return json(401, { error: 'not_authenticated' });

  const { data: profile, error: readErr } = await db.from('profiles')
    .select('paddle_customer_id, paddle_subscription_id').eq('id', user.id).maybeSingle();
  if (readErr) { console.error(readErr); return json(500, { error: 'db_read' }); }
  const customerId = profile?.paddle_customer_id;
  if (!customerId) return json(400, { error: 'no_customer' });

  const subscriptionIds = profile?.paddle_subscription_id ? [profile.paddle_subscription_id] : [];
  const resp = await fetch(`${base}/customers/${customerId}/portal-sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${PADDLE_API_KEY}`, 'content-type': 'application/json' },
    body: JSON.stringify({ subscription_ids: subscriptionIds }),
  });
  if (!resp.ok) {
    console.error('paddle-portal: Paddle API error', resp.status, await resp.text());
    return json(502, { error: 'paddle_error' });
  }
  // сессия одноразовая и короткоживущая — не кэшируем, отдаём только ссылку (не весь объект сессии)
  const data = await resp.json();
  const url = data?.data?.urls?.general?.overview;
  if (!url) { console.error('paddle-portal: no overview url in response', JSON.stringify(data)); return json(502, { error: 'paddle_error' }); }
  return json(200, { url });
});
