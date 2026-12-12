create table if not exists public.collab_sessions (
  id         uuid primary key default gen_random_uuid(),
  token      text not null unique,
  pack_id    uuid not null references public.packs(id) on delete cascade,
  host_id    uuid not null references public.profiles(id) on delete cascade,
  max_guests int not null default 5 check (max_guests between 1 and 20),
  created_at bigint not null,
  expires_at bigint not null,
  ended_at   bigint
);
create index if not exists collab_sessions_host_idx on public.collab_sessions (host_id) where ended_at is null;
create index if not exists collab_sessions_pack_idx on public.collab_sessions (pack_id);

create table if not exists public.collab_members (
  session_id uuid not null references public.collab_sessions(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  joined_at  bigint not null,
  primary key (session_id, user_id)
);

alter table public.collab_sessions enable row level security;
alter table public.collab_members enable row level security;
revoke all on public.collab_sessions, public.collab_members from anon, authenticated;

create or replace function public.collab_is_pro(p_user uuid)
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_user and (p.plan = 'pro' or p.is_partner or p.pro_px_until > public.px_now_ms())
  ) or (p_user = auth.uid() and public.is_admin());
$$;
revoke all on function public.collab_is_pro(uuid) from public, anon, authenticated;

drop function if exists public.collab_start(uuid);
create or replace function public.collab_start(p_pack uuid)
returns table (session_token text, session_expires bigint)
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  k public.packs; s public.collab_sessions;
  v_now bigint := public.px_now_ms();
  v_until bigint := public.px_now_ms() + 28800000;
begin
  if not public.collab_is_pro(v_uid) then raise exception 'not_pro'; end if;
  select * into k from public.packs where id = p_pack;
  if not found or k.owner_id <> v_uid then raise exception 'bad_pack'; end if;
  if k.locked then raise exception 'pack_locked'; end if;
  select * into s from public.collab_sessions c
    where c.pack_id = p_pack and c.host_id = v_uid and c.ended_at is null and c.expires_at > v_now
    order by c.created_at desc limit 1;
  if found then
    update public.collab_sessions set expires_at = v_until where id = s.id;
    return query select s.token, v_until;
    return;
  end if;
  update public.collab_sessions set ended_at = v_now where host_id = v_uid and ended_at is null;
  insert into public.collab_sessions (token, pack_id, host_id, created_at, expires_at)
  values (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), p_pack, v_uid, v_now, v_until)
  returning * into s;
  return query select s.token, s.expires_at;
end;
$$;

drop function if exists public.collab_end(text);
create or replace function public.collab_end(p_token text)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_uid uuid := public.px_guard();
begin
  update public.collab_sessions set ended_at = public.px_now_ms()
  where token = p_token and host_id = v_uid and ended_at is null;
end;
$$;

drop function if exists public.collab_info(text);
create or replace function public.collab_info(p_token text)
returns table (active boolean, pack_name text, pack_version text, host_name text, host_avatar text, member_count int, guest_limit int, joined boolean, is_host boolean, own_pack uuid)
language sql security definer set search_path = public
as $$
  select (s.ended_at is null and s.expires_at > public.px_now_ms()), k.name, k.version, h.name, h.avatar,
         (select count(*)::int from public.collab_members m where m.session_id = s.id),
         s.max_guests,
         exists (select 1 from public.collab_members m where m.session_id = s.id and m.user_id = auth.uid()),
         s.host_id = auth.uid(),
         case when s.host_id = auth.uid() then s.pack_id end
  from public.collab_sessions s
  join public.packs k on k.id = s.pack_id
  join public.profiles h on h.id = s.host_id
  where s.token = p_token;
$$;

drop function if exists public.collab_join(text);
create or replace function public.collab_join(p_token text)
returns table (r_pack_id uuid, r_name text, r_version text, r_host uuid)
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  s public.collab_sessions; k public.packs; v_n int;
  v_now bigint := public.px_now_ms();
begin
  select * into s from public.collab_sessions c where c.token = p_token;
  if not found or s.ended_at is not null or s.expires_at <= v_now then raise exception 'session_closed'; end if;
  if s.host_id = v_uid then raise exception 'is_host'; end if;
  if not exists (select 1 from public.collab_members m where m.session_id = s.id and m.user_id = v_uid) then
    select count(*)::int into v_n from public.collab_members m where m.session_id = s.id;
    if v_n >= s.max_guests then raise exception 'session_full'; end if;
    insert into public.collab_members (session_id, user_id, joined_at) values (s.id, v_uid, v_now);
  end if;
  select * into k from public.packs where id = s.pack_id;
  return query select k.id, k.name, k.version, s.host_id;
end;
$$;

drop function if exists public.collab_pack(text);
create or replace function public.collab_pack(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  s public.collab_sessions; k public.packs;
begin
  select * into s from public.collab_sessions c where c.token = p_token;
  if not found or s.ended_at is not null or s.expires_at <= public.px_now_ms() then raise exception 'session_closed'; end if;
  if s.host_id <> v_uid and not exists (select 1 from public.collab_members m where m.session_id = s.id and m.user_id = v_uid) then
    raise exception 'not_member';
  end if;
  select * into k from public.packs where id = s.pack_id;
  return jsonb_build_object(
    'id', k.id, 'owner_id', k.owner_id, 'name', k.name, 'description', k.description,
    'version', k.version, 'icon', k.icon, 'textures', k.textures
  );
end;
$$;

drop function if exists public.collab_claim(text);
create or replace function public.collab_claim(p_token text)
returns int
language plpgsql security definer set search_path = public
as $$
declare
  v_uid uuid := public.px_guard();
  s public.collab_sessions;
  v_now bigint := public.px_now_ms();
  v_mine bigint; v_others int;
begin
  select * into s from public.collab_sessions c where c.token = p_token;
  if not found then return 0; end if;
  if s.host_id = v_uid then v_mine := s.created_at;
  else select m.joined_at into v_mine from public.collab_members m where m.session_id = s.id and m.user_id = v_uid;
  end if;
  if v_mine is null or v_now - v_mine < 120000 then return 0; end if;
  select count(*)::int into v_others from (
    select s.created_at as ts where s.host_id <> v_uid
    union all
    select m.joined_at from public.collab_members m where m.session_id = s.id and m.user_id <> v_uid
  ) x where v_now - x.ts >= 120000;
  if v_others < 1 then return 0; end if;
  return public.px_award(v_uid, 'first_collab');
end;
$$;

create or replace function public.collab_can_use(p_token text)
returns boolean
language sql security definer set search_path = public stable
as $$
  select exists (
    select 1 from public.collab_sessions s
    where s.token = p_token and s.ended_at is null and s.expires_at > public.px_now_ms()
      and (s.host_id = auth.uid() or exists (select 1 from public.collab_members m where m.session_id = s.id and m.user_id = auth.uid()))
  );
$$;

revoke all on function public.collab_start(uuid) from public, anon;
revoke all on function public.collab_end(text) from public, anon;
revoke all on function public.collab_info(text) from public;
revoke all on function public.collab_join(text) from public, anon;
revoke all on function public.collab_pack(text) from public, anon;
revoke all on function public.collab_claim(text) from public, anon;
revoke all on function public.collab_can_use(text) from public, anon;
grant execute on function public.collab_start(uuid) to authenticated;
grant execute on function public.collab_end(text) to authenticated;
grant execute on function public.collab_info(text) to anon, authenticated;
grant execute on function public.collab_join(text) to authenticated;
grant execute on function public.collab_pack(text) to authenticated;
grant execute on function public.collab_claim(text) to authenticated;
grant execute on function public.collab_can_use(text) to authenticated;

do $$
begin
  execute 'drop policy if exists collab_realtime_read on realtime.messages';
  execute 'drop policy if exists collab_realtime_write on realtime.messages';
  execute $p$create policy collab_realtime_read on realtime.messages for select to authenticated
    using (realtime.topic() like 'collab:%' and public.collab_can_use(substr(realtime.topic(), 8)))$p$;
  execute $p$create policy collab_realtime_write on realtime.messages for insert to authenticated
    with check (realtime.topic() like 'collab:%' and public.collab_can_use(substr(realtime.topic(), 8)))$p$;
exception when others then
  raise notice 'realtime policies skipped: %', sqlerrm;
end;
$$;
