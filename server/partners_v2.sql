-- Партнёрка, часть 2. Выполнять ПОСЛЕ referral.sql и partners.sql. Безопасно перезапускать.
--
-- Что меняется:
--  1) Ставки теперь в таблице partner_settings (меняет админ), а не зашиты в функцию.
--  2) Начисления фиксируются в журнале partner_ledger по ставке НА МОМЕНТ начисления —
--     смена ставки не пересчитывает старое (раньше баланс считался как «регистрации × ставка»,
--     и после смены цены менялись бы уже выведенные суммы).
--  3) Завершение партнёрства: «вывести и завершить» (после выплаты, новые начисления сгорают)
--     или сразу, если на балансе меньше минимума.
--  4) Реф-код при регистрации принимается только действующий партнёрский.

-- ---------------------------------------------------------------------------
-- Ставки (одна строка)
-- ---------------------------------------------------------------------------
create table if not exists public.partner_settings (
  id           boolean primary key default true check (id),
  signup_cents int not null default 7 check (signup_cents >= 0),
  pro_cents    int not null default 100 check (pro_cents >= 0),
  updated_at   bigint
);
insert into public.partner_settings (id) values (true) on conflict (id) do nothing;
alter table public.partner_settings enable row level security;
revoke insert, update, delete on public.partner_settings from authenticated, anon;
drop policy if exists "partner_settings_read" on public.partner_settings;
create policy "partner_settings_read" on public.partner_settings for select using (true);

-- с какого момента аккаунт — партнёр: регистрации ДО этого момента ему не засчитываются
alter table public.profiles add column if not exists partner_since bigint;
update public.profiles set partner_since = 0 where is_partner and partner_since is null;

-- ---------------------------------------------------------------------------
-- Журнал начислений. Одна запись на приглашённого и вид (signup / pro) — дважды не начислить.
-- referred_id при удалении аккаунта приглашённого обнуляется, а начисление остаётся.
-- ---------------------------------------------------------------------------
create table if not exists public.partner_ledger (
  id          bigint generated always as identity primary key,
  partner_id  uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid references public.profiles(id) on delete set null,
  kind        text not null check (kind in ('signup', 'pro')),
  cents       int not null,
  created_at  bigint not null,
  unique (referred_id, kind)
);
-- 'adjust' — корректировка (при самостоятельном завершении партнёрства остаток меньше минимума сгорает)
alter table public.partner_ledger drop constraint if exists partner_ledger_kind_check;
alter table public.partner_ledger add constraint partner_ledger_kind_check check (kind in ('signup', 'pro', 'adjust'));
create index if not exists partner_ledger_partner_idx on public.partner_ledger (partner_id);
alter table public.partner_ledger enable row level security;
revoke insert, update, delete on public.partner_ledger from authenticated, anon;
drop policy if exists "partner_ledger_self_read" on public.partner_ledger;
create policy "partner_ledger_self_read" on public.partner_ledger for select using (partner_id = auth.uid());
drop policy if exists "partner_ledger_admin_read" on public.partner_ledger;
create policy "partner_ledger_admin_read" on public.partner_ledger for select using (public.is_admin());

-- заявка на вывод может сразу закрывать партнёрство
alter table public.partner_payouts add column if not exists closes_partnership boolean not null default false;

-- Перенос уже накопленного по старой формуле (регистрации × ставка) — один раз, по ставкам v1 (0.07 / 1.00)
insert into public.partner_ledger (partner_id, referred_id, kind, cents, created_at)
select pa.id, p.id, 'signup', 7, (extract(epoch from now()) * 1000)::bigint
from public.profiles pa
join public.profiles p on p.referred_by = pa.partner_code and p.id <> pa.id
join auth.users u on u.id = p.id
where pa.is_partner and u.email_confirmed_at is not null
on conflict (referred_id, kind) do nothing;
insert into public.partner_ledger (partner_id, referred_id, kind, cents, created_at)
select pa.id, p.id, 'pro', 100, (extract(epoch from now()) * 1000)::bigint
from public.profiles pa
join public.profiles p on p.referred_by = pa.partner_code and p.id <> pa.id
join auth.users u on u.id = p.id
where pa.is_partner and u.email_confirmed_at is not null and p.paddle_subscription_id is not null
on conflict (referred_id, kind) do nothing;

-- ---------------------------------------------------------------------------
-- Начислить новые подтверждённые регистрации/подписки партнёру по ТЕКУЩЕЙ ставке.
-- Если у партнёра висит заявка «вывести и завершить» — ничего не начисляем (новое сгорает).
-- ---------------------------------------------------------------------------
create or replace function public.partner_sync(p_partner uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_code text; v_since bigint; v_sig int; v_pro int;
  v_now bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select p.partner_code, coalesce(p.partner_since, 0) into v_code, v_since from public.profiles p where p.id = p_partner and p.is_partner;
  if v_code is null then return; end if;
  if exists (select 1 from public.partner_payouts x where x.user_id = p_partner and x.status = 'pending' and x.closes_partnership) then return; end if;
  select s.signup_cents, s.pro_cents into v_sig, v_pro from public.partner_settings s where s.id;

  insert into public.partner_ledger (partner_id, referred_id, kind, cents, created_at)
  select p_partner, p.id, 'signup', v_sig, v_now
  from public.profiles p join auth.users u on u.id = p.id
  where p.referred_by = v_code and p.id <> p_partner and p.created_at >= v_since and u.email_confirmed_at is not null
  on conflict (referred_id, kind) do nothing;

  insert into public.partner_ledger (partner_id, referred_id, kind, cents, created_at)
  select p_partner, p.id, 'pro', v_pro, v_now
  from public.profiles p join auth.users u on u.id = p.id
  where p.referred_by = v_code and p.id <> p_partner and p.created_at >= v_since and u.email_confirmed_at is not null
    and p.paddle_subscription_id is not null
  on conflict (referred_id, kind) do nothing;
end;
$$;
revoke all on function public.partner_sync(uuid) from public, anon, authenticated;

-- Закончить партнёрство (внутренняя): снимает флаг; Pro остаётся только при живой подписке Paddle
create or replace function public.partner_end(p_user uuid)
returns void
language sql security definer set search_path = public
as $$
  update public.profiles set
    is_partner = false, partner_code = null,
    plan = case when paddle_subscription_status in ('active', 'trialing', 'past_due') then plan else 'free' end
  where id = p_user;
$$;
revoke all on function public.partner_end(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Статистика партнёра (с синхронизацией). Теперь volatile — пишет в журнал.
-- ---------------------------------------------------------------------------
drop function if exists public.partner_stats();
create or replace function public.partner_stats()
returns table (
  code text, signups int, pro int, earned_cents int, requested_cents int, paid_cents int, available_cents int,
  signup_rate_cents int, pro_rate_cents int, closing boolean
)
language plpgsql security definer set search_path = public
as $$
declare
  v_code text; v_signups int; v_pro int; v_earned int; v_req int; v_paid int; v_closing boolean;
  v_sig int; v_prorate int;
begin
  select p.partner_code into v_code from public.profiles p where p.id = auth.uid() and p.is_partner;
  if v_code is null then raise exception 'not_partner'; end if;
  perform public.partner_sync(auth.uid());

  select coalesce(count(*) filter (where l.kind = 'signup'), 0), coalesce(count(*) filter (where l.kind = 'pro'), 0), coalesce(sum(l.cents), 0)
    into v_signups, v_pro, v_earned
  from public.partner_ledger l where l.partner_id = auth.uid();

  select coalesce(sum(x.amount_cents) filter (where x.status = 'pending'), 0),
         coalesce(sum(x.amount_cents) filter (where x.status = 'paid'), 0),
         coalesce(bool_or(x.status = 'pending' and x.closes_partnership), false)
    into v_req, v_paid, v_closing
  from public.partner_payouts x where x.user_id = auth.uid();

  select s.signup_cents, s.pro_cents into v_sig, v_prorate from public.partner_settings s where s.id;
  return query select v_code, v_signups, v_pro, v_earned, v_req, v_paid, greatest(v_earned - v_req - v_paid, 0), v_sig, v_prorate, v_closing;
end;
$$;

-- Заявка на вывод. p_close = true — «вывести и завершить партнёрство» (закроется после выплаты)
drop function if exists public.partner_request_payout(text);
create or replace function public.partner_request_payout(p_contact text, p_close boolean default false)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  s record;
  v_contact text := btrim(coalesce(p_contact, ''));
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  if length(v_contact) < 3 or length(v_contact) > 200 then raise exception 'bad_contact'; end if;
  select * into s from public.partner_stats();
  if s.closing then raise exception 'already_closing'; end if;
  if s.available_cents < 5000 then raise exception 'below_minimum'; end if;
  insert into public.partner_payouts (user_id, amount_cents, contact, created_at, closes_partnership)
  values (auth.uid(), s.available_cents, v_contact, (extract(epoch from now()) * 1000)::bigint, coalesce(p_close, false));
  return s.available_cents;
end;
$$;

-- Завершить партнёрство сразу. Нельзя, если накоплено на вывод (≥ 50 €) — тогда «вывести и завершить»,
-- чтобы деньги не сгорели по ошибке; нельзя и пока висит заявка «вывести и завершить».
create or replace function public.partner_quit()
returns void
language plpgsql security definer set search_path = public
as $$
declare s record;
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtext(auth.uid()::text));
  select * into s from public.partner_stats();
  if s.closing then raise exception 'already_closing'; end if;
  if s.available_cents >= 5000 then raise exception 'has_balance'; end if;
  -- остаток меньше минимума сгорает (чтобы не вернулся, если человека когда-нибудь снова сделают партнёром)
  if s.available_cents > 0 then
    insert into public.partner_ledger (partner_id, referred_id, kind, cents, created_at)
    values (auth.uid(), null, 'adjust', -s.available_cents, (extract(epoch from now()) * 1000)::bigint);
  end if;
  perform public.partner_end(auth.uid());
end;
$$;

-- ---------------------------------------------------------------------------
-- Админ
-- ---------------------------------------------------------------------------
drop function if exists public.admin_referral_stats();
create or replace function public.admin_referral_stats()
returns table (code text, total int, confirmed int, pro int, earned_cents int)
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  perform public.partner_sync(pp.id) from public.profiles pp where pp.is_partner;
  return query
    select r.ref, r.total, r.confirmed, r.pro,
           coalesce((select sum(l.cents)::int from public.partner_ledger l join public.profiles pa on pa.id = l.partner_id where pa.partner_code = r.ref), 0)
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

-- Менять цены. Перед сменой всё накопленное по старым ставкам фиксируется в журнале.
create or replace function public.admin_set_rates(p_signup_cents int, p_pro_cents int)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_signup_cents is null or p_pro_cents is null or p_signup_cents < 0 or p_pro_cents < 0 or p_signup_cents > 100000 or p_pro_cents > 100000 then
    raise exception 'bad_rate';
  end if;
  perform public.partner_sync(pp.id) from public.profiles pp where pp.is_partner;
  update public.partner_settings set signup_cents = p_signup_cents, pro_cents = p_pro_cents, updated_at = (extract(epoch from now()) * 1000)::bigint where id;
end;
$$;

create or replace function public.admin_set_partner(p_user_id uuid, p_code text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_code text; v_was boolean;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_code is null then
    perform public.partner_end(p_user_id);
    return;
  end if;
  v_code := nullif(left(lower(regexp_replace(p_code, '[^a-zA-Z0-9_-]', '', 'g')), 32), '');
  if v_code is null then raise exception 'bad_code'; end if;
  select is_partner into v_was from public.profiles where id = p_user_id;
  update public.profiles set
    is_partner = true, partner_code = v_code, plan = 'pro',
    partner_since = case when coalesce(v_was, false) then partner_since else (extract(epoch from now()) * 1000)::bigint end
  where id = p_user_id;
exception when unique_violation then
  raise exception 'code_taken';
end;
$$;

-- Отметить выплаченным. Если заявка закрывала партнёрство — оно заканчивается именно сейчас.
create or replace function public.admin_mark_payout_paid(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_user uuid; v_close boolean;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.partner_payouts set status = 'paid', paid_at = (extract(epoch from now()) * 1000)::bigint
  where id = p_id and status = 'pending'
  returning user_id, closes_partnership into v_user, v_close;
  if v_close then perform public.partner_end(v_user); end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Публично: есть ли такой партнёрский код (форма регистрации) — и рефка в профиль только валидная
-- ---------------------------------------------------------------------------
create or replace function public.partner_code_exists(p_code text)
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (select 1 from public.profiles where is_partner and partner_code = lower(btrim(p_code)));
$$;
grant execute on function public.partner_code_exists(text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_ref text;
begin
  v_ref := nullif(left(lower(regexp_replace(coalesce(new.raw_user_meta_data->>'ref', ''), '[^a-zA-Z0-9_-]', '', 'g')), 32), '');
  -- код сохраняем, только если это действующий партнёр; чужое/устаревшее значение молча отбрасываем
  if v_ref is not null and not exists (select 1 from public.profiles where is_partner and partner_code = v_ref) then v_ref := null; end if;
  insert into public.profiles (id, email, name, consent_terms_at, consent_terms_version, consent_marketing, consent_marketing_at, created_at, referred_by)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'consent_terms_at')::bigint, 0),
    coalesce(new.raw_user_meta_data->>'consent_terms_version', ''),
    coalesce((new.raw_user_meta_data->>'consent_marketing')::boolean, false),
    (new.raw_user_meta_data->>'consent_marketing_at')::bigint,
    (extract(epoch from now()) * 1000)::bigint,
    v_ref
  );
  return new;
end;
$$;

-- права
revoke all on function public.partner_stats() from public, anon;
revoke all on function public.partner_request_payout(text, boolean) from public, anon;
revoke all on function public.partner_quit() from public, anon;
revoke all on function public.admin_referral_stats() from public, anon;
revoke all on function public.admin_set_rates(int, int) from public, anon;
revoke all on function public.admin_set_partner(uuid, text) from public, anon;
revoke all on function public.admin_mark_payout_paid(uuid) from public, anon;
grant execute on function public.partner_stats() to authenticated;
grant execute on function public.partner_request_payout(text, boolean) to authenticated;
grant execute on function public.partner_quit() to authenticated;
grant execute on function public.admin_referral_stats() to authenticated;
grant execute on function public.admin_set_rates(int, int) to authenticated;
grant execute on function public.admin_set_partner(uuid, text) to authenticated;
grant execute on function public.admin_mark_payout_paid(uuid) to authenticated;

-- partner_earned_cents из v1 больше не нужна
drop function if exists public.partner_earned_cents(int, int);
