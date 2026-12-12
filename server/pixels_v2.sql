alter table public.px_config
  add column if not exists reward_first_pack   int not null default 20  check (reward_first_pack between 0 and 100000),
  add column if not exists reward_first_export int not null default 30  check (reward_first_export between 0 and 100000),
  add column if not exists reward_first_collab int not null default 100 check (reward_first_collab between 0 and 100000),
  add column if not exists reward_invite       int not null default 100 check (reward_invite between 0 and 100000),
  add column if not exists invite_cap          int not null default 10  check (invite_cap between 0 and 1000),
  add column if not exists price_highlight     int not null default 150 check (price_highlight between 1 and 10000000),
  add column if not exists max_highlight_hours int not null default 72  check (max_highlight_hours between 24 and 720);

alter table public.profiles add column if not exists invite_code text;
alter table public.profiles add column if not exists invited_by uuid references public.profiles(id) on delete set null;
alter table public.profiles add column if not exists px_badge text;
alter table public.profiles add column if not exists px_frame text;
create unique index if not exists profiles_invite_code_idx on public.profiles (invite_code) where invite_code is not null;
create index if not exists profiles_invited_by_idx on public.profiles (invited_by) where invited_by is not null;

alter table public.packs add column if not exists highlight_until bigint not null default 0;

create table if not exists public.px_shop_items (
  id     text primary key,
  kind   text not null check (kind in ('badge', 'frame')),
  price  int not null check (price between 1 and 10000000),
  active boolean not null default true,
  sort   int not null default 0
);
insert into public.px_shop_items (id, kind, price, sort) values
  ('pickaxe', 'badge', 150, 10), ('heart', 'badge', 150, 20), ('creeper', 'badge', 200, 30), ('sword', 'badge', 200, 40),
  ('flame', 'badge', 250, 50), ('gem', 'badge', 300, 60), ('emerald', 'badge', 300, 70), ('star', 'badge', 400, 80),
  ('grass', 'frame', 300, 110), ('lapis', 'frame', 400, 120), ('redstone', 'frame', 400, 130), ('gold', 'frame', 600, 140),
  ('amethyst', 'frame', 600, 150), ('diamond', 'frame', 900, 160), ('rainbow', 'frame', 1500, 170)
on conflict (id) do nothing;

create table if not exists public.px_inventory (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  item_id     text not null references public.px_shop_items(id) on delete cascade,
  acquired_at bigint not null,
  primary key (user_id, item_id)
);

create table if not exists public.px_achievements (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  key        text not null,
  reward     int not null,
  created_at bigint not null,
  primary key (user_id, key)
);

alter table public.px_shop_items enable row level security;
alter table public.px_inventory enable row level security;
alter table public.px_achievements enable row level security;
revoke insert, update, delete on public.px_shop_items, public.px_inventory, public.px_achievements from authenticated, anon;

drop policy if exists "px_shop_items_read" on public.px_shop_items;
create policy "px_shop_items_read" on public.px_shop_items for select using (true);
drop policy if exists "px_inventory_read" on public.px_inventory;
create policy "px_inventory_read" on public.px_inventory for select using (user_id = auth.uid() or public.is_admin());
drop policy if exists "px_achievements_read" on public.px_achievements;
create policy "px_achievements_read" on public.px_achievements for select using (user_id = auth.uid() or public.is_admin());

create or replace function public.px_award(p_user uuid, p_key text)
returns int
language plpgsql security definer set search_path = public
as $$
declare c public.px_config; v_amount int;
begin
  select * into c from public.px_config where id;
  v_amount := case p_key
    when 'first_pack' then c.reward_first_pack
    when 'first_export' then c.reward_first_export
    when 'first_collab' then c.reward_first_collab
    else null end;
  if v_amount is null then raise exception 'bad_achievement'; end if;
  if not public.px_confirmed(p_user) then return 0; end if;
  insert into public.px_achievements (user_id, key, reward, created_at) values (p_user, p_key, v_amount, public.px_now_ms())
  on conflict (user_id, key) do nothing;
  if not found then return 0; end if;
  if v_amount > 0 then
    perform public.px_apply(p_user, v_amount, 'achievement', p_key, 'ach:' || p_key, null);
  end if;
  return v_amount;
end;
$$;
revoke all on function public.px_award(uuid, text) from public, anon, authenticated;

create or replace function public.px_invite_reward(p_friend uuid)
returns void
language plpgsql security definer set search_path = public
as $$
declare c public.px_config; v_inviter uuid; v_name text; v_count int;
begin
  select * into c from public.px_config where id;
  select p.invited_by, p.name into v_inviter, v_name from public.profiles p where p.id = p_friend;
  if v_inviter is null or c.reward_invite <= 0 or v_inviter = p_friend then return; end if;
  if not public.px_confirmed(p_friend) then return; end if;
  if exists (select 1 from public.profiles i where i.id = v_inviter and i.banned) then return; end if;
  if exists (select 1 from public.px_ledger l where l.user_id = v_inviter and l.ref = 'invite:' || p_friend) then return; end if;
  select count(*)::int into v_count from public.px_ledger l where l.user_id = v_inviter and l.kind = 'invite';
  if v_count >= c.invite_cap then return; end if;
  perform public.px_apply(v_inviter, c.reward_invite, 'invite', v_name, 'invite:' || p_friend, null);
end;
$$;
revoke all on function public.px_invite_reward(uuid) from public, anon, authenticated;

create or replace function public.px_pack_rewards()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.locked or new.origin is not null or new.textures is null or new.textures = '{}'::jsonb then return new; end if;
  begin perform public.px_award(new.owner_id, 'first_pack'); exception when others then null; end;
  begin perform public.px_invite_reward(new.owner_id); exception when others then null; end;
  return new;
end;
$$;
revoke all on function public.px_pack_rewards() from public, anon, authenticated;

drop trigger if exists packs_px_rewards_insert on public.packs;
create trigger packs_px_rewards_insert after insert on public.packs
  for each row when (new.textures <> '{}'::jsonb) execute function public.px_pack_rewards();
drop trigger if exists packs_px_rewards_update on public.packs;
create trigger packs_px_rewards_update after update of textures on public.packs
  for each row when (old.textures = '{}'::jsonb and new.textures <> '{}'::jsonb) execute function public.px_pack_rewards();

drop function if exists public.px_claim_achievement(text);
create or replace function public.px_claim_achievement(p_key text)
returns int
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard();
begin
  if p_key <> 'first_export' then raise exception 'not_available'; end if;
  if not exists (select 1 from public.packs k where k.owner_id = v_uid) then raise exception 'not_available'; end if;
  return public.px_award(v_uid, p_key);
end;
$$;

drop function if exists public.px_my_invite();
create or replace function public.px_my_invite()
returns table (code text, invited int, rewarded int, cap int, reward int)
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard(); v_code text; c public.px_config; i int := 0;
begin
  select * into c from public.px_config where id;
  select p.invite_code into v_code from public.profiles p where p.id = v_uid for update;
  while v_code is null and i < 8 loop
    i := i + 1;
    v_code := 'u' || substr(md5(random()::text || clock_timestamp()::text || v_uid::text), 1, 8);
    begin
      update public.profiles set invite_code = v_code where id = v_uid;
    exception when unique_violation then
      v_code := null;
    end;
  end loop;
  if v_code is null then raise exception 'failed'; end if;
  return query select v_code,
    (select count(*)::int from public.profiles x where x.invited_by = v_uid),
    (select count(*)::int from public.px_ledger l where l.user_id = v_uid and l.kind = 'invite'),
    c.invite_cap, c.reward_invite;
end;
$$;

create or replace function public.ref_code_exists(p_code text)
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from public.profiles
    where (is_partner and partner_code = lower(btrim(p_code))) or invite_code = lower(btrim(p_code))
  );
$$;
grant execute on function public.ref_code_exists(text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare v_ref text; v_inviter uuid;
begin
  v_ref := nullif(left(lower(regexp_replace(coalesce(new.raw_user_meta_data->>'ref', ''), '[^a-zA-Z0-9_-]', '', 'g')), 32), '');
  if v_ref is not null and not exists (select 1 from public.profiles where is_partner and partner_code = v_ref) then
    select p.id into v_inviter from public.profiles p where p.invite_code = v_ref;
    v_ref := null;
  end if;
  insert into public.profiles (id, email, name, consent_terms_at, consent_terms_version, consent_marketing, consent_marketing_at, created_at, referred_by, invited_by)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'consent_terms_at')::bigint, 0),
    coalesce(new.raw_user_meta_data->>'consent_terms_version', ''),
    coalesce((new.raw_user_meta_data->>'consent_marketing')::boolean, false),
    (new.raw_user_meta_data->>'consent_marketing_at')::bigint,
    (extract(epoch from now()) * 1000)::bigint,
    v_ref,
    v_inviter
  );
  return new;
end;
$$;

drop function if exists public.px_shop_buy(text);
create or replace function public.px_shop_buy(p_item text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard(); it public.px_shop_items; a record;
begin
  select * into it from public.px_shop_items where id = p_item and active;
  if not found then raise exception 'no_item'; end if;
  insert into public.px_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  perform 1 from public.px_wallets w where w.user_id = v_uid for update;
  if exists (select 1 from public.px_inventory i where i.user_id = v_uid and i.item_id = p_item) then raise exception 'already_owned'; end if;
  select * into a from public.px_apply(v_uid, -it.price, 'shop', p_item, 'shop:' || p_item, null);
  insert into public.px_inventory (user_id, item_id, acquired_at) values (v_uid, p_item, public.px_now_ms());
  return a.new_balance;
end;
$$;

drop function if exists public.px_equip(text, text);
create or replace function public.px_equip(p_kind text, p_item text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard();
begin
  if p_kind not in ('badge', 'frame') then raise exception 'no_item'; end if;
  if p_item is not null and not exists (
    select 1 from public.px_inventory i join public.px_shop_items s on s.id = i.item_id
    where i.user_id = v_uid and i.item_id = p_item and s.kind = p_kind
  ) then raise exception 'not_owned'; end if;
  if p_kind = 'badge' then update public.profiles set px_badge = p_item where id = v_uid;
  else update public.profiles set px_frame = p_item where id = v_uid; end if;
end;
$$;

drop function if exists public.px_highlight_pack(uuid, text);
create or replace function public.px_highlight_pack(p_pack uuid, p_ref text)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard(); c public.px_config; k public.packs; a record;
  v_now bigint := public.px_now_ms(); v_until bigint;
begin
  if p_ref is null or char_length(p_ref) < 8 or char_length(p_ref) > 64 then raise exception 'bad_ref'; end if;
  select * into c from public.px_config where id;
  select * into k from public.packs where id = p_pack;
  if not found or k.owner_id <> v_uid then raise exception 'bad_pack'; end if;
  if k.hidden or k.blocked or k.locked or k.origin is not null or k.textures = '{}'::jsonb then raise exception 'pack_not_eligible'; end if;
  if exists (select 1 from public.px_ledger l where l.user_id = v_uid and l.ref = 'hl:' || p_ref) then return k.highlight_until; end if;
  v_until := greatest(k.highlight_until, v_now) + 86400000;
  if v_until - v_now > c.max_highlight_hours::bigint * 3600000 then raise exception 'stock_limit'; end if;
  select * into a from public.px_apply(v_uid, -c.price_highlight, 'highlight', left(k.name, 60), 'hl:' || p_ref, null);
  update public.packs set highlight_until = v_until where id = p_pack;
  return v_until;
end;
$$;

drop function if exists public.admin_px_set_config(int, int, int, int, int, int, int, int, int);
drop function if exists public.admin_px_set_config(jsonb);
create or replace function public.admin_px_set_config(p_cfg jsonb)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  update public.px_config set
    price_week = coalesce((p_cfg->>'price_week')::int, price_week),
    price_month = coalesce((p_cfg->>'price_month')::int, price_month),
    max_pro_days = coalesce((p_cfg->>'max_pro_days')::int, max_pro_days),
    daily_reward = coalesce((p_cfg->>'daily_reward')::int, daily_reward),
    streak_len = coalesce((p_cfg->>'streak_len')::int, streak_len),
    streak_bonus = coalesce((p_cfg->>'streak_bonus')::int, streak_bonus),
    vote_reward = coalesce((p_cfg->>'vote_reward')::int, vote_reward),
    vote_cap = coalesce((p_cfg->>'vote_cap')::int, vote_cap),
    voter_min_age_days = coalesce((p_cfg->>'voter_min_age_days')::int, voter_min_age_days),
    reward_first_pack = coalesce((p_cfg->>'reward_first_pack')::int, reward_first_pack),
    reward_first_export = coalesce((p_cfg->>'reward_first_export')::int, reward_first_export),
    reward_first_collab = coalesce((p_cfg->>'reward_first_collab')::int, reward_first_collab),
    reward_invite = coalesce((p_cfg->>'reward_invite')::int, reward_invite),
    invite_cap = coalesce((p_cfg->>'invite_cap')::int, invite_cap),
    price_highlight = coalesce((p_cfg->>'price_highlight')::int, price_highlight),
    max_highlight_hours = coalesce((p_cfg->>'max_highlight_hours')::int, max_highlight_hours),
    updated_at = public.px_now_ms()
  where id;
exception when check_violation or invalid_text_representation or numeric_value_out_of_range then
  raise exception 'bad_config';
end;
$$;

drop function if exists public.admin_px_shop_set(text, int, boolean);
create or replace function public.admin_px_shop_set(p_item text, p_price int, p_active boolean)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_admin uuid := public.px_admin_guard();
begin
  update public.px_shop_items set price = coalesce(p_price, price), active = coalesce(p_active, active) where id = p_item;
  if not found then raise exception 'no_item'; end if;
exception when check_violation then
  raise exception 'bad_config';
end;
$$;

drop function if exists public.get_public_profiles(uuid[]);
create or replace function public.get_public_profiles(p_ids uuid[] default null)
returns table (id uuid, name text, avatar text, plan text, banned boolean, created_at bigint, is_partner boolean, badge text, frame text)
language sql security definer set search_path = public stable
as $$
  select id, name, avatar,
         case when plan = 'pro' or pro_px_until > public.px_now_ms() then 'pro' else plan end,
         banned, created_at, is_partner, px_badge, px_frame
  from public.profiles
  where p_ids is null or id = any(p_ids);
$$;
grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated;

revoke all on function public.px_claim_achievement(text) from public, anon;
revoke all on function public.px_my_invite() from public, anon;
revoke all on function public.px_shop_buy(text) from public, anon;
revoke all on function public.px_equip(text, text) from public, anon;
revoke all on function public.px_highlight_pack(uuid, text) from public, anon;
revoke all on function public.admin_px_set_config(jsonb) from public, anon;
revoke all on function public.admin_px_shop_set(text, int, boolean) from public, anon;
grant execute on function public.px_claim_achievement(text) to authenticated;
grant execute on function public.px_my_invite() to authenticated;
grant execute on function public.px_shop_buy(text) to authenticated;
grant execute on function public.px_equip(text, text) to authenticated;
grant execute on function public.px_highlight_pack(uuid, text) to authenticated;
grant execute on function public.admin_px_set_config(jsonb) to authenticated;
grant execute on function public.admin_px_shop_set(text, int, boolean) to authenticated;

insert into public.px_achievements (user_id, key, reward, created_at)
select distinct k.owner_id, 'first_pack', 0, public.px_now_ms()
from public.packs k join public.profiles p on p.id = k.owner_id
where not k.locked and k.origin is null and k.textures <> '{}'::jsonb
on conflict (user_id, key) do nothing;
