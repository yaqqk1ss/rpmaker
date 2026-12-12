alter table public.profiles add column if not exists pro_px_until bigint not null default 0;

create or replace function public.px_now_ms()
returns bigint
language sql stable
as $$ select (extract(epoch from now()) * 1000)::bigint $$;

create table if not exists public.px_config (
  id                 boolean primary key default true check (id),
  price_week         int not null default 900  check (price_week between 1 and 10000000),
  price_month        int not null default 3000 check (price_month between 1 and 10000000),
  max_pro_days       int not null default 60   check (max_pro_days between 7 and 365),
  daily_reward       int not null default 5    check (daily_reward between 0 and 100000),
  streak_len         int not null default 7    check (streak_len between 2 and 60),
  streak_bonus       int not null default 50   check (streak_bonus between 0 and 100000),
  vote_reward        int not null default 2    check (vote_reward between 0 and 100000),
  vote_cap           int not null default 5    check (vote_cap between 1 and 50),
  voter_min_age_days int not null default 3    check (voter_min_age_days between 0 and 365),
  updated_at         bigint
);
insert into public.px_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.px_wallets (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  balance    bigint not null default 0 check (balance >= 0),
  frozen     boolean not null default false,
  streak     int not null default 0,
  last_claim date,
  updated_at bigint not null default 0
);

create table if not exists public.px_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  delta         bigint not null check (delta <> 0),
  balance_after bigint not null check (balance_after >= 0),
  kind          text not null,
  reason        text not null default '',
  ref           text,
  actor         uuid references public.profiles(id) on delete set null,
  created_at    bigint not null
);
create unique index if not exists px_ledger_ref_idx on public.px_ledger (user_id, ref) where ref is not null;
create index if not exists px_ledger_user_idx on public.px_ledger (user_id, id desc);
create index if not exists px_ledger_recent_idx on public.px_ledger (id desc);

create table if not exists public.px_events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 3 and 80),
  description text not null default '' check (char_length(description) <= 600),
  starts_at   bigint not null,
  ends_at     bigint not null,
  prizes      int[] not null default '{1000,500,250}' check (array_length(prizes, 1) between 1 and 10),
  min_entries int not null default 10 check (min_entries between 1 and 1000),
  status      text not null default 'active' check (status in ('active', 'closed', 'cancelled')),
  note        text not null default '',
  created_at  bigint not null,
  closed_at   bigint,
  check (ends_at > starts_at)
);

create table if not exists public.px_entries (
  event_id     uuid not null references public.px_events(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  pack_id      uuid not null references public.packs(id) on delete cascade,
  disqualified boolean not null default false,
  created_at   bigint not null,
  primary key (event_id, user_id)
);

create table if not exists public.px_votes (
  event_id   uuid not null,
  voter_id   uuid not null references public.profiles(id) on delete cascade,
  entry_user uuid not null,
  created_at bigint not null,
  primary key (event_id, voter_id, entry_user),
  foreign key (event_id, entry_user) references public.px_entries(event_id, user_id) on delete cascade
);
create index if not exists px_votes_entry_idx on public.px_votes (event_id, entry_user);

create table if not exists public.px_event_winners (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.px_events(id) on delete cascade,
  place      int not null,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  pack_id    uuid,
  votes      int not null,
  prize      int not null,
  status     text not null default 'pending' check (status in ('pending', 'paid', 'rejected')),
  decided_at bigint,
  unique (event_id, place)
);

alter table public.px_config enable row level security;
alter table public.px_wallets enable row level security;
alter table public.px_ledger enable row level security;
alter table public.px_events enable row level security;
alter table public.px_entries enable row level security;
alter table public.px_votes enable row level security;
alter table public.px_event_winners enable row level security;

revoke insert, update, delete on public.px_config, public.px_wallets, public.px_ledger, public.px_events,
  public.px_entries, public.px_votes, public.px_event_winners from authenticated, anon;

drop policy if exists "px_config_read" on public.px_config;
create policy "px_config_read" on public.px_config for select using (true);
drop policy if exists "px_wallets_read" on public.px_wallets;
create policy "px_wallets_read" on public.px_wallets for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "px_ledger_read" on public.px_ledger;
create policy "px_ledger_read" on public.px_ledger for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "px_events_read" on public.px_events;
create policy "px_events_read" on public.px_events for select using (true);
drop policy if exists "px_entries_read" on public.px_entries;
create policy "px_entries_read" on public.px_entries for select using (not disqualified or user_id = auth.uid() or public.is_admin());
drop policy if exists "px_votes_read" on public.px_votes;
create policy "px_votes_read" on public.px_votes for select using (voter_id = auth.uid() or public.is_admin());
drop policy if exists "px_winners_read" on public.px_event_winners;
create policy "px_winners_read" on public.px_event_winners for select using (status = 'paid' or user_id = auth.uid() or public.is_admin());

create or replace function public.px_apply(
  p_user uuid, p_delta bigint, p_kind text, p_reason text, p_ref text, p_actor uuid, p_force boolean default false,
  out applied boolean, out new_balance bigint
)
language plpgsql security definer set search_path = public
as $$
declare v_bal bigint; v_frozen boolean;
begin
  if p_delta is null or p_delta = 0 then raise exception 'bad_amount'; end if;
  insert into public.px_wallets (user_id) values (p_user) on conflict (user_id) do nothing;
  select w.balance, w.frozen into v_bal, v_frozen from public.px_wallets w where w.user_id = p_user for update;
  if p_ref is not null and exists (select 1 from public.px_ledger l where l.user_id = p_user and l.ref = p_ref) then
    applied := false; new_balance := v_bal; return;
  end if;
  if v_frozen and not p_force then raise exception 'frozen'; end if;
  if v_bal + p_delta < 0 then raise exception 'insufficient'; end if;
  update public.px_wallets set balance = v_bal + p_delta, updated_at = public.px_now_ms() where user_id = p_user;
  insert into public.px_ledger (user_id, delta, balance_after, kind, reason, ref, actor, created_at)
  values (p_user, p_delta, v_bal + p_delta, p_kind, left(coalesce(p_reason, ''), 200), p_ref, p_actor, public.px_now_ms());
  applied := true; new_balance := v_bal + p_delta;
end;
$$;
revoke all on function public.px_apply(uuid, bigint, text, text, text, uuid, boolean) from public, anon, authenticated;

create or replace function public.px_guard()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if exists (select 1 from public.profiles p where p.id = v_uid and p.banned) then raise exception 'forbidden'; end if;
  return v_uid;
end;
$$;
revoke all on function public.px_guard() from public, anon, authenticated;

create or replace function public.px_confirmed(p_user uuid)
returns boolean
language sql security definer set search_path = public stable
as $$ select exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null) $$;
revoke all on function public.px_confirmed(uuid) from public, anon, authenticated;

drop function if exists public.px_me();
create or replace function public.px_me()
returns table (balance bigint, frozen boolean, streak int, claimed_today boolean, pro_px_until bigint)
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard();
begin
  insert into public.px_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  return query
    select w.balance, w.frozen,
           case when w.last_claim is not null and w.last_claim >= current_date - 1 then w.streak else 0 end,
           coalesce(w.last_claim = current_date, false),
           p.pro_px_until
    from public.px_wallets w join public.profiles p on p.id = w.user_id
    where w.user_id = v_uid;
end;
$$;

drop function if exists public.px_claim_daily();
create or replace function public.px_claim_daily()
returns table (reward int, streak int, balance bigint)
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  c public.px_config;
  v_last date; v_streak int; v_frozen boolean; v_new int; v_reward int; v_bal bigint;
begin
  if not public.px_confirmed(v_uid) then raise exception 'not_confirmed'; end if;
  select * into c from public.px_config where id;
  insert into public.px_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select w.last_claim, w.streak, w.frozen into v_last, v_streak, v_frozen from public.px_wallets w where w.user_id = v_uid for update;
  if v_frozen then raise exception 'frozen'; end if;
  if v_last = current_date then raise exception 'already_claimed'; end if;
  v_new := case when v_last = current_date - 1 then v_streak + 1 else 1 end;
  v_reward := c.daily_reward + case when v_new % c.streak_len = 0 then c.streak_bonus else 0 end;
  if v_reward > 0 then
    select a.new_balance into v_bal from public.px_apply(v_uid, v_reward, 'daily', 'streak ' || v_new, 'daily:' || current_date, null) a;
  else
    select w.balance into v_bal from public.px_wallets w where w.user_id = v_uid;
  end if;
  update public.px_wallets w set streak = v_new, last_claim = current_date where w.user_id = v_uid;
  return query select v_reward, v_new, v_bal;
end;
$$;

drop function if exists public.px_buy_pro(text, text);
create or replace function public.px_buy_pro(p_plan text, p_ref text)
returns table (applied boolean, balance bigint, pro_px_until bigint)
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  c public.px_config;
  v_price int; v_days int; v_until bigint; v_new bigint; v_now bigint := public.px_now_ms();
  a record;
begin
  if p_ref is null or char_length(p_ref) < 8 or char_length(p_ref) > 64 then raise exception 'bad_ref'; end if;
  select * into c from public.px_config where id;
  if exists (select 1 from public.profiles pr where pr.id = v_uid and (pr.plan = 'pro' or pr.is_partner)) then raise exception 'already_pro'; end if;
  if p_plan = 'week' then v_price := c.price_week; v_days := 7;
  elsif p_plan = 'month' then v_price := c.price_month; v_days := 30;
  else raise exception 'bad_plan'; end if;
  insert into public.px_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  perform 1 from public.px_wallets w where w.user_id = v_uid for update;
  select pr.pro_px_until into v_until from public.profiles pr where pr.id = v_uid for update;
  if exists (select 1 from public.px_ledger l where l.user_id = v_uid and l.ref = 'buy:' || p_ref) then
    return query select false, (select w.balance from public.px_wallets w where w.user_id = v_uid), v_until;
    return;
  end if;
  v_new := greatest(v_until, v_now) + v_days::bigint * 86400000;
  if v_new - v_now > c.max_pro_days::bigint * 86400000 then raise exception 'stock_limit'; end if;
  select * into a from public.px_apply(v_uid, -v_price, 'buy_pro', p_plan, 'buy:' || p_ref, null);
  update public.profiles set pro_px_until = v_new where id = v_uid;
  return query select true, a.new_balance, v_new;
end;
$$;

drop function if exists public.px_events_overview();
create or replace function public.px_events_overview()
returns table (
  id uuid, title text, description text, starts_at bigint, ends_at bigint, prizes int[], min_entries int, status text, note text,
  entries int, my_pack uuid, my_votes int
)
language plpgsql security definer set search_path = public stable
as $$
declare v_uid uuid := public.px_guard();
begin
  return query
    select e.id, e.title, e.description, e.starts_at, e.ends_at, e.prizes, e.min_entries, e.status, e.note,
           (select count(*)::int from public.px_entries x where x.event_id = e.id and not x.disqualified),
           (select x.pack_id from public.px_entries x where x.event_id = e.id and x.user_id = v_uid),
           (select count(*)::int from public.px_votes v where v.event_id = e.id and v.voter_id = v_uid)
    from public.px_events e
    order by (e.status = 'active') desc, e.starts_at desc
    limit 30;
end;
$$;

drop function if exists public.px_event_board(uuid);
create or replace function public.px_event_board(p_event uuid)
returns table (user_id uuid, user_name text, pack_id uuid, pack_name text, icon text, votes int, my_vote boolean, mine boolean, disqualified boolean)
language plpgsql security definer set search_path = public stable
as $$
declare v_uid uuid := public.px_guard();
begin
  return query
    select x.user_id, pr.name, x.pack_id, k.name, k.icon,
           (select count(*)::int from public.px_votes v where v.event_id = x.event_id and v.entry_user = x.user_id),
           exists (select 1 from public.px_votes v where v.event_id = x.event_id and v.entry_user = x.user_id and v.voter_id = v_uid),
           x.user_id = v_uid,
           x.disqualified
    from public.px_entries x
    join public.profiles pr on pr.id = x.user_id
    join public.packs k on k.id = x.pack_id
    where x.event_id = p_event and (not x.disqualified or public.is_admin())
    order by 6 desc, x.created_at asc
    limit 200;
end;
$$;

drop function if exists public.px_event_enter(uuid, uuid);
create or replace function public.px_event_enter(p_event uuid, p_pack uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  e public.px_events; k public.packs; v_now bigint := public.px_now_ms();
  x public.px_entries;
begin
  if not public.px_confirmed(v_uid) then raise exception 'not_confirmed'; end if;
  select * into e from public.px_events where id = p_event;
  if not found or e.status <> 'active' or v_now < e.starts_at or v_now > e.ends_at then raise exception 'event_closed'; end if;
  select * into k from public.packs where id = p_pack;
  if not found or k.owner_id <> v_uid then raise exception 'bad_pack'; end if;
  if k.hidden or k.blocked or k.locked or k.origin is not null or k.textures = '{}'::jsonb then raise exception 'pack_not_eligible'; end if;
  select * into x from public.px_entries where event_id = p_event and user_id = v_uid for update;
  if found then
    if x.disqualified then raise exception 'disqualified'; end if;
    if exists (select 1 from public.px_votes v where v.event_id = p_event and v.entry_user = v_uid) then raise exception 'has_votes'; end if;
    update public.px_entries set pack_id = p_pack where event_id = p_event and user_id = v_uid;
  else
    insert into public.px_entries (event_id, user_id, pack_id, created_at) values (p_event, v_uid, p_pack, v_now);
  end if;
end;
$$;

drop function if exists public.px_event_vote(uuid, uuid);
create or replace function public.px_event_vote(p_event uuid, p_entry_user uuid)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  c public.px_config; e public.px_events; v_now bigint := public.px_now_ms(); v_created bigint; v_count int;
begin
  if not public.px_confirmed(v_uid) then raise exception 'not_confirmed'; end if;
  select * into c from public.px_config where id;
  select pr.created_at into v_created from public.profiles pr where pr.id = v_uid;
  if v_now - v_created < c.voter_min_age_days::bigint * 86400000 then raise exception 'account_too_new'; end if;
  if p_entry_user = v_uid then raise exception 'own_entry'; end if;
  select * into e from public.px_events where id = p_event;
  if not found or e.status <> 'active' or v_now < e.starts_at or v_now > e.ends_at then raise exception 'event_closed'; end if;
  if not exists (select 1 from public.px_entries x where x.event_id = p_event and x.user_id = p_entry_user and not x.disqualified) then raise exception 'no_entry'; end if;
  perform pg_advisory_xact_lock(hashtext(v_uid::text || p_event::text));
  if (select count(*) from public.px_votes v where v.event_id = p_event and v.voter_id = v_uid) >= c.vote_cap then raise exception 'vote_limit'; end if;
  begin
    insert into public.px_votes (event_id, voter_id, entry_user, created_at) values (p_event, v_uid, p_entry_user, v_now);
  exception when unique_violation then
    raise exception 'already_voted';
  end;
  if c.vote_reward > 0 then
    perform public.px_apply(v_uid, c.vote_reward, 'vote', e.title, 'vote:' || p_event || ':' || p_entry_user, null);
  end if;
  select count(*)::int into v_count from public.px_votes v where v.event_id = p_event and v.entry_user = p_entry_user;
  return v_count;
end;
$$;

create or replace function public.px_admin_guard()
returns uuid
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return auth.uid();
end;
$$;
revoke all on function public.px_admin_guard() from public, anon, authenticated;

drop function if exists public.admin_px_adjust(uuid, bigint, text, text);
create or replace function public.admin_px_adjust(p_user uuid, p_delta bigint, p_reason text, p_ref text default null)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard(); a record;
begin
  if p_delta is null or p_delta = 0 or abs(p_delta) > 1000000 then raise exception 'bad_amount'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'reason_required'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'no_user'; end if;
  select * into a from public.px_apply(p_user, p_delta, 'admin', btrim(p_reason), p_ref, v_admin, true);
  return a.new_balance;
end;
$$;

drop function if exists public.admin_px_reset(uuid, text);
create or replace function public.admin_px_reset(p_user uuid, p_reason text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard(); v_bal bigint; a record;
begin
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'reason_required'; end if;
  insert into public.px_wallets (user_id) values (p_user) on conflict (user_id) do nothing;
  select w.balance into v_bal from public.px_wallets w where w.user_id = p_user for update;
  if v_bal = 0 then return 0; end if;
  select * into a from public.px_apply(p_user, -v_bal, 'reset', btrim(p_reason), null, v_admin, true);
  return a.new_balance;
end;
$$;

drop function if exists public.admin_px_freeze(uuid, boolean);
create or replace function public.admin_px_freeze(p_user uuid, p_frozen boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  if not exists (select 1 from public.profiles where id = p_user) then raise exception 'no_user'; end if;
  insert into public.px_wallets (user_id, frozen) values (p_user, coalesce(p_frozen, false))
  on conflict (user_id) do update set frozen = excluded.frozen, updated_at = public.px_now_ms();
end;
$$;

drop function if exists public.admin_px_bulk_grant(text, int, text, text);
create or replace function public.admin_px_bulk_grant(p_audience text, p_amount int, p_reason text, p_ref text)
returns int
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard(); v_count int := 0; r record; v_since bigint := public.px_now_ms() - 7::bigint * 86400000;
begin
  if p_amount is null or p_amount < 1 or p_amount > 100000 then raise exception 'bad_amount'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 3 then raise exception 'reason_required'; end if;
  if p_ref is null or char_length(p_ref) < 8 or char_length(p_ref) > 64 then raise exception 'bad_ref'; end if;
  if p_audience not in ('all', 'active7', 'pro') then raise exception 'bad_audience'; end if;
  for r in
    select p.id from public.profiles p
    where not p.banned
      and (p_audience = 'all'
        or (p_audience = 'pro' and (p.plan = 'pro' or p.pro_px_until > public.px_now_ms()))
        or (p_audience = 'active7' and (
              exists (select 1 from public.daily_quota q where q.user_id = p.id and q.day >= current_date - 7)
              or exists (select 1 from public.packs k where k.owner_id = p.id and k.updated_at >= v_since))))
  loop
    if (select a.applied from public.px_apply(r.id, p_amount, 'bulk', btrim(p_reason), 'bulk:' || p_ref, v_admin, true) a) then
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

drop function if exists public.admin_px_set_config(int, int, int, int, int, int, int, int, int);
create or replace function public.admin_px_set_config(
  p_price_week int, p_price_month int, p_max_pro_days int, p_daily_reward int, p_streak_len int,
  p_streak_bonus int, p_vote_reward int, p_vote_cap int, p_voter_min_age_days int
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  update public.px_config set
    price_week = p_price_week, price_month = p_price_month, max_pro_days = p_max_pro_days, daily_reward = p_daily_reward,
    streak_len = p_streak_len, streak_bonus = p_streak_bonus, vote_reward = p_vote_reward, vote_cap = p_vote_cap,
    voter_min_age_days = p_voter_min_age_days, updated_at = public.px_now_ms()
  where id;
exception when check_violation then
  raise exception 'bad_config';
end;
$$;

drop function if exists public.admin_event_save(uuid, text, text, bigint, bigint, int[], int);
create or replace function public.admin_event_save(
  p_id uuid, p_title text, p_description text, p_starts bigint, p_ends bigint, p_prizes int[], p_min_entries int
)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard(); v_id uuid := p_id; v_prize int;
begin
  if p_prizes is null or array_length(p_prizes, 1) is null then raise exception 'bad_prizes'; end if;
  foreach v_prize in array p_prizes loop
    if v_prize is null or v_prize < 1 or v_prize > 1000000 then raise exception 'bad_prizes'; end if;
  end loop;
  if p_id is null then
    insert into public.px_events (title, description, starts_at, ends_at, prizes, min_entries, created_at)
    values (btrim(p_title), coalesce(p_description, ''), p_starts, p_ends, p_prizes, p_min_entries, public.px_now_ms())
    returning id into v_id;
  else
    update public.px_events set title = btrim(p_title), description = coalesce(p_description, ''), starts_at = p_starts, ends_at = p_ends,
      prizes = p_prizes, min_entries = p_min_entries
    where id = p_id and status = 'active';
    if not found then raise exception 'event_not_editable'; end if;
  end if;
  return v_id;
exception when check_violation then
  raise exception 'bad_event';
end;
$$;

drop function if exists public.admin_event_close(uuid);
create or replace function public.admin_event_close(p_id uuid)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_admin uuid := public.px_admin_guard();
  e public.px_events; v_entries int; v_winners int := 0; v_note text := '';
begin
  select * into e from public.px_events where id = p_id for update;
  if not found or e.status <> 'active' then raise exception 'event_not_editable'; end if;
  select count(*)::int into v_entries from public.px_entries x where x.event_id = p_id and not x.disqualified;
  if v_entries < e.min_entries then
    v_note := 'not_enough_entries';
  else
    insert into public.px_event_winners (event_id, place, user_id, pack_id, votes, prize)
    select p_id, s.place::int, s.user_id, s.pack_id, s.votes, e.prizes[s.place::int]
    from (
      select row_number() over (order by cnt.votes desc, cnt.created_at asc) as place, cnt.user_id, cnt.pack_id, cnt.votes
      from (
        select x.user_id, x.pack_id, x.created_at,
               (select count(*)::int from public.px_votes v where v.event_id = p_id and v.entry_user = x.user_id) as votes
        from public.px_entries x where x.event_id = p_id and not x.disqualified
      ) cnt
      where cnt.votes > 0
    ) s
    where s.place <= array_length(e.prizes, 1);
    get diagnostics v_winners = row_count;
    if v_winners = 0 then v_note := 'no_votes'; end if;
  end if;
  update public.px_events set status = 'closed', closed_at = public.px_now_ms(), note = v_note where id = p_id;
  return v_winners;
end;
$$;

drop function if exists public.admin_event_cancel(uuid);
create or replace function public.admin_event_cancel(p_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  update public.px_events set status = 'cancelled', closed_at = public.px_now_ms() where id = p_id and status = 'active';
  if not found then raise exception 'event_not_editable'; end if;
end;
$$;

drop function if exists public.admin_winner_decide(uuid, boolean);
create or replace function public.admin_winner_decide(p_id uuid, p_approve boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard(); w public.px_event_winners; t text;
begin
  select * into w from public.px_event_winners where id = p_id for update;
  if not found or w.status <> 'pending' then raise exception 'winner_not_pending'; end if;
  if p_approve then
    select title into t from public.px_events where id = w.event_id;
    perform public.px_apply(w.user_id, w.prize, 'contest', t || ' #' || w.place, 'contest:' || w.event_id || ':' || w.place, v_admin, true);
    update public.px_event_winners set status = 'paid', decided_at = public.px_now_ms() where id = p_id;
  else
    update public.px_event_winners set status = 'rejected', decided_at = public.px_now_ms() where id = p_id;
  end if;
end;
$$;

drop function if exists public.admin_entry_disqualify(uuid, uuid, boolean);
create or replace function public.admin_entry_disqualify(p_event uuid, p_user uuid, p_value boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  if not exists (select 1 from public.px_events where id = p_event and status = 'active') then raise exception 'event_not_editable'; end if;
  update public.px_entries set disqualified = coalesce(p_value, false) where event_id = p_event and user_id = p_user;
end;
$$;

create or replace function public.check_and_record_quota()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_plan text;
  v_px bigint;
  v_limit int;
  v_created int;
begin
  if new.locked then return new; end if;
  select plan, pro_px_until into v_plan, v_px from public.profiles where id = new.owner_id;
  v_limit := case when v_plan = 'pro' or v_px > public.px_now_ms() or public.is_admin() then 10 else 2 end;
  insert into public.daily_quota (user_id, day, created) values (new.owner_id, current_date, 0)
    on conflict (user_id, day) do nothing;
  select created into v_created from public.daily_quota where user_id = new.owner_id and day = current_date for update;
  if v_created >= v_limit then raise exception 'quota_exceeded'; end if;
  update public.daily_quota set created = created + 1 where user_id = new.owner_id and day = current_date;
  return new;
end;
$$;

create or replace function public.check_and_record_quota_on_unlock()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_plan text;
  v_px bigint;
  v_limit int;
  v_created int;
begin
  if old.locked and not new.locked then
    select plan, pro_px_until into v_plan, v_px from public.profiles where id = new.owner_id;
    v_limit := case when v_plan = 'pro' or v_px > public.px_now_ms() or public.is_admin() then 10 else 2 end;
    insert into public.daily_quota (user_id, day, created) values (new.owner_id, current_date, 0)
      on conflict (user_id, day) do nothing;
    select created into v_created from public.daily_quota where user_id = new.owner_id and day = current_date for update;
    if v_created >= v_limit then raise exception 'quota_exceeded'; end if;
    update public.daily_quota set created = created + 1 where user_id = new.owner_id and day = current_date;
  end if;
  return new;
end;
$$;

drop function if exists public.get_public_profiles(uuid[]);
create or replace function public.get_public_profiles(p_ids uuid[] default null)
returns table (id uuid, name text, avatar text, plan text, banned boolean, created_at bigint, is_partner boolean)
language sql security definer set search_path = public stable
as $$
  select id, name, avatar,
         case when plan = 'pro' or pro_px_until > public.px_now_ms() then 'pro' else plan end,
         banned, created_at, is_partner
  from public.profiles
  where p_ids is null or id = any(p_ids);
$$;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated;

revoke all on function public.px_me() from public, anon;
revoke all on function public.px_claim_daily() from public, anon;
revoke all on function public.px_buy_pro(text, text) from public, anon;
revoke all on function public.px_events_overview() from public, anon;
revoke all on function public.px_event_board(uuid) from public, anon;
revoke all on function public.px_event_enter(uuid, uuid) from public, anon;
revoke all on function public.px_event_vote(uuid, uuid) from public, anon;
revoke all on function public.admin_px_adjust(uuid, bigint, text, text) from public, anon;
revoke all on function public.admin_px_reset(uuid, text) from public, anon;
revoke all on function public.admin_px_freeze(uuid, boolean) from public, anon;
revoke all on function public.admin_px_bulk_grant(text, int, text, text) from public, anon;
revoke all on function public.admin_px_set_config(int, int, int, int, int, int, int, int, int) from public, anon;
revoke all on function public.admin_event_save(uuid, text, text, bigint, bigint, int[], int) from public, anon;
revoke all on function public.admin_event_close(uuid) from public, anon;
revoke all on function public.admin_event_cancel(uuid) from public, anon;
revoke all on function public.admin_winner_decide(uuid, boolean) from public, anon;
revoke all on function public.admin_entry_disqualify(uuid, uuid, boolean) from public, anon;
grant execute on function public.px_me() to authenticated;
grant execute on function public.px_claim_daily() to authenticated;
grant execute on function public.px_buy_pro(text, text) to authenticated;
grant execute on function public.px_events_overview() to authenticated;
grant execute on function public.px_event_board(uuid) to authenticated;
grant execute on function public.px_event_enter(uuid, uuid) to authenticated;
grant execute on function public.px_event_vote(uuid, uuid) to authenticated;
grant execute on function public.admin_px_adjust(uuid, bigint, text, text) to authenticated;
grant execute on function public.admin_px_reset(uuid, text) to authenticated;
grant execute on function public.admin_px_freeze(uuid, boolean) to authenticated;
grant execute on function public.admin_px_bulk_grant(text, int, text, text) to authenticated;
grant execute on function public.admin_px_set_config(int, int, int, int, int, int, int, int, int) to authenticated;
grant execute on function public.admin_event_save(uuid, text, text, bigint, bigint, int[], int) to authenticated;
grant execute on function public.admin_event_close(uuid) to authenticated;
grant execute on function public.admin_event_cancel(uuid) to authenticated;
grant execute on function public.admin_winner_decide(uuid, boolean) to authenticated;
grant execute on function public.admin_entry_disqualify(uuid, uuid, boolean) to authenticated;
