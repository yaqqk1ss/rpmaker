-- Коды восстановления пароля (см. комментарий в supabase_schema.sql). Безопасно выполнять
-- отдельно на уже заполненной базе — создаёт только новую таблицу и функцию, существующие
-- данные не трогает. pgcrypto уже включён в этом проекте (digest/gen_random_uuid).
create table if not exists public.recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  code_hash  text not null,
  used_at    bigint,
  created_at bigint not null
);
create index if not exists recovery_codes_user_idx on public.recovery_codes (user_id);
alter table public.recovery_codes enable row level security;

create or replace function public.self_set_recovery_codes(p_codes text[])
returns void
language plpgsql security definer set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  if array_length(p_codes, 1) is null or array_length(p_codes, 1) > 16 then raise exception 'bad_codes'; end if;
  delete from public.recovery_codes where user_id = v_uid;
  foreach v_code in array p_codes loop
    insert into public.recovery_codes (user_id, code_hash, created_at)
    values (v_uid, encode(digest(v_code, 'sha256'), 'hex'), (extract(epoch from now()) * 1000)::bigint);
  end loop;
end;
$$;
revoke execute on function public.self_set_recovery_codes(text[]) from public, anon;
grant execute on function public.self_set_recovery_codes(text[]) to authenticated;
