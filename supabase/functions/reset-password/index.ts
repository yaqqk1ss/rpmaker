// Supabase Edge Function: сброс пароля по коду восстановления (без доступа к почте —
// приложение не умеет принимать deep-link из письма, см. README про Site URL).
// Коды выдаёт authApi.generateRecoveryCodes() (src/lib/auth.ts), хэш (sha256 hex) лежит
// в public.recovery_codes. Менять пароль произвольному пользователю можно только через
// service-role (auth.admin.updateUserById) — обычный RPC из Postgres так не умеет.
//
// Секреты: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY — подставляются Supabase автоматически.
// Деплой: supabase functions deploy reset-password --no-verify-jwt
// (вызывающий как раз забыл пароль — сессии и JWT у него нет).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...CORS } });

// та же проверка, что checkPassword() в src/lib/auth.ts — латиница, цифры, обычные спецсимволы
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;
const PASSWORD_RE = /^[A-Za-z0-9!@#$%^&*()_+\-=[\]{}|;:'",.<>/?`~\\]+$/;
function validPassword(p: string): boolean {
  return p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX && PASSWORD_RE.test(p) && /[A-Za-z]/.test(p) && /[0-9]/.test(p);
}

/** та же каноникализация, что canonCode() на клиенте — без неё хэш не совпадёт */
function canonCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.error('reset-password: missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
    return json(500, { error: 'misconfigured' });
  }

  let body: { email?: string; code?: string; newPassword?: string };
  try { body = await req.json(); } catch { return json(400, { error: 'bad_json' }); }

  const email = (body.email ?? '').trim().toLowerCase();
  const code = canonCode(body.code ?? '');
  const newPassword = body.newPassword ?? '';
  if (!email || !code || !validPassword(newPassword)) return json(400, { error: 'invalid_input' });

  const db = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  const { data: profile } = await db.from('profiles').select('id').eq('email', email).maybeSingle();
  const hash = await sha256Hex(code);

  // Не раскрываем, существует ли такая почта — несуществующий email просто никогда не
  // найдёт совпадение кода, ответ в обоих случаях один и тот же (см. анти-энумерацию в auth.ts).
  const { data: match } = profile
    ? await db.from('recovery_codes').select('id').eq('user_id', profile.id).eq('code_hash', hash).is('used_at', null).maybeSingle()
    : { data: null };
  if (!match) return json(400, { error: 'invalid_code' });

  const { error: pwErr } = await db.auth.admin.updateUserById(profile!.id, { password: newPassword });
  if (pwErr) { console.error(pwErr); return json(500, { error: 'password_update_failed' }); }

  // Код сгорает только после успешной смены пароля — если бы наоборот, сбой на этом шаге
  // сжёг бы код без реального сброса пароля.
  const { error: markErr } = await db.from('recovery_codes').update({ used_at: Date.now() }).eq('id', match.id);
  if (markErr) console.error('reset-password: failed to mark code used', markErr);

  return json(200, { ok: true });
});
