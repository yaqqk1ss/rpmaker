drop view if exists public.public_profiles;
drop function if exists public.get_public_profiles(uuid[]);

create or replace function public.get_public_profiles(p_ids uuid[] default null)
returns table (id uuid, name text, avatar text, plan text, banned boolean, created_at bigint)
language sql security definer set search_path = public stable
as $$
  select id, name, avatar, plan, banned, created_at
  from public.profiles
  where p_ids is null or id = any(p_ids);
$$;

grant execute on function public.get_public_profiles(uuid[]) to anon, authenticated;
