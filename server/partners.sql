-- Партнёрская программа. Выполнять ПОСЛЕ server/referral.sql (нужна колонка profiles.referred_by).
-- Безопасно перезапускать: всё через IF NOT EXISTS / CREATE OR REPLACE.
--
-- Модель: партнёр — обычный аккаунт с is_partner = true и своим partner_code. Регистрации по
-- ссылке ?ref=<partner_code> пишут этот код в profiles.referred_by (см. referral.sql).
-- Партнёру admin_set_partner() ставит plan = 'pro' — серверные квоты (триггеры паков) смотрят
-- на plan, поэтому возможности Pro у него настоящие, а не только на вид в интерфейсе.
--
-- Начисление считаем ТОЛЬКО по подтверждённым почтам (auth.users.email_confirmed_at) — иначе
-- можно накрутить регистрациями с чужими адресами. Ставки — в partner_earned_cents(): меняются
-- здесь одним местом, клиент сумму не считает, только показывает.

alter table public.profiles add column if not exists is_partner boolean not null default false;
alter table public.profiles add column if not exists partner_code text;
create unique index if not exists profiles_partner_code_key on public.profiles (partner_code) where partner_code is not null;
-- is_partner / partner_code не входят в колоночные права UPDATE для authenticated (см. supabase_schema.sql),
-- так что пользователь сам партнёром стать не может.

-- ---------------------------------------------------------------------------
-- Ставки: 0.07 € за подтверждённую регистрацию + 1.00 € за каждого, кто оформил подписку
-- (paddle_subscription_id заполняет только вебхук Paddle).
-- ---------------------------------------------------------------------------
create or replace function public.partner_earned_cents(p_signups int, p_pro int)
returns int language sql immutable as $$
  select p_signups * 7 + p_pro * 100;
$$;

-- ---------------------------------------------------------------------------
-- Заявки на выплату. Пишутся только через RPC partner_request_payout().
-- ---------------------------------------------------------------------------
create table if not exists public.partner_payouts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  amount_cents int not null check (amount_cents > 0),
  contact      text not null,
  status       text not null default 'pending' check (status in ('pending', 'paid')),
  created_at   bigint not null,
  paid_at      bigint
);
alter table public.partner_payouts enable row level security;
revoke insert, update, delete on public.partner_payouts from authenticated, anon;
drop policy if exists "partner_payouts_self_read" on public.partner_payouts;
create policy "partner_payouts_self_read" on public.partner_payouts for select using (user_id = auth.uid());
drop policy if exists "partner_payouts_admin_read" on public.partner_payouts;
create policy "partner_payouts_admin_read" on public.partner_payouts for select using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Статистика самого партнёра (security definer — читает auth.users, недоступный клиенту)
-- ---------------------------------------------------------------------------
create or replace function public.partner_stats()
returns table (code text, signups int, pro int, earned_cents int, requested_cents int, paid_cents int, available_cents int)
language plpgsql security definer set search_path = public stable
as $$
declare
  v_code text; v_signups int; v_pro int; v_earned int; v_req int; v_paid int;
begin
  select p.partner_code into v_code from public.profiles p where p.id = auth.uid() and p.is_partner;
  if v_code is null then raise exception 'not_partner'; end if;

  select count(*) filter (where u.email_confirmed_at is not null),
         count(*) filter (where u.email_confirmed_at is not null and p.paddle_subscription_id is not null)
    into v_signups, v_pro
  from public.profiles p join auth.users u on u.id = p.id
  where p.referred_by = v_code and p.id <> auth.uid();

  v_earned := public.partner_earned_cents(v_signups, v_pro);
  select coalesce(sum(x.amount_cents) filter (where x.status = 'pending'), 0),
         coalesce(sum(x.amount_cents) filter (where x.status = 'paid'), 0)
    into v_req, v_paid
  from public.partner_payouts x where x.user_id = auth.uid();

  return query select v_code, v_signups, v_pro, v_earned, v_req, v_paid, greatest(v_earned - v_req - v_paid, 0);
end;
$$;

-- Заявка на вывод: только если накоплено не меньше 50 €; забирает весь доступный остаток.
create or replace function public.partner_request_payout(p_contact text)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  s record;
  v_contact text := btrim(coalesce(p_contact, ''));
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text)); -- два клика подряд не создадут две заявки на одну сумму
  if length(v_contact) < 3 or length(v_contact) > 200 then raise exception 'bad_contact'; end if;
  select * into s from public.partner_stats();
  if s.available_cents < 5000 then raise exception 'below_minimum'; end if;
  insert into public.partner_payouts (user_id, amount_cents, contact, created_at)
  values (auth.uid(), s.available_cents, v_contact, (extract(epoch from now()) * 1000)::bigint);
  return s.available_cents;
end;
$$;

-- ---------------------------------------------------------------------------
-- Админ: статистика по всем реф-кодам (в т.ч. не партнёрским), назначение/снятие партнёра, выплаты
-- ---------------------------------------------------------------------------
create or replace function public.admin_referral_stats()
returns table (code text, total int, confirmed int, pro int, earned_cents int)
language plpgsql security definer set search_path = public stable
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
    select r.ref, r.total, r.confirmed, r.pro, public.partner_earned_cents(r.confirmed, r.pro)
    from (
      select p.referred_by as ref,
             count(*)::int as total,
             (count(*) filter (where u.email_confirmed_at is not null))::int as confirmed,
             (count(*) filter (where u.email_confirmed_at is not null and p.paddle_subscription_id is not null))::int as pro
      from public.profiles p join auth.users u on u.id = p.id
      where p.referred_by is not null
      group by p.referred_by
    ) r;
end;
$$;

-- p_code = null — снять партнёрку (Pro остаётся только если есть живая подписка Paddle)
create or replace function public.admin_set_partner(p_user_id uuid, p_code text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_code text;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_code is null then
    update public.profiles set
      is_partner = false, partner_code = null,
      plan = case when paddle_subscription_status in ('active', 'trialing', 'past_due') then plan else 'free' end
    where id = p_user_id;
    return;
  end if;
  v_code := nullif(left(lower(regexp_replace(p_code, '[^a-zA-Z0-9_-]', '', 'g')), 32), '');
  if v_code is null then raise exception 'bad_code'; end if;
  update public.profiles set is_partner = true, partner_code = v_code, plan = 'pro' where id = p_user_id;
exception when unique_violation then
  raise exception 'code_taken';
end;
$$;

create or replace function public.admin_mark_payout_paid(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.partner_payouts set status = 'paid', paid_at = (extract(epoch from now()) * 1000)::bigint
  where id = p_id and status = 'pending';
end;
$$;

-- публичный срез профиля теперь знает, партнёр ли игрок (для тега на странице игрока)
drop function if exists public.get_public_profiles(uuid[]);
create or replace function public.get_public_profiles(p_ids uuid[] default null)
returns table (id uuid, name text, avatar text, plan text, banned boolean, created_at bigint, is_partner boolean)
language sql security definer set search_path = public stable
as $$
  select id, name, avatar, plan, banned, created_at, is_partner
  from public.profiles
  where p_ids is null or id = any(p_ids);
$$;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated;

-- служебные функции — только вошедшим (внутри ещё своя проверка)
revoke all on function public.partner_stats() from public, anon;
revoke all on function public.partner_request_payout(text) from public, anon;
revoke all on function public.admin_referral_stats() from public, anon;
revoke all on function public.admin_set_partner(uuid, text) from public, anon;
revoke all on function public.admin_mark_payout_paid(uuid) from public, anon;
grant execute on function public.partner_stats() to authenticated;
grant execute on function public.partner_request_payout(text) to authenticated;
grant execute on function public.admin_referral_stats() to authenticated;
grant execute on function public.admin_set_partner(uuid, text) to authenticated;
grant execute on function public.admin_mark_payout_paid(uuid) to authenticated;
