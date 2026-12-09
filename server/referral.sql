-- Реферальная метка партнёра (канал/блогер). Код приходит из ?ref= на сайте или вводится
-- вручную при регистрации и кладётся в metadata signUp → сюда.
-- Безопасно выполнять отдельно: добавляет колонку и пересоздаёт функцию триггера.
-- Обычный пользователь изменить referred_by не может — колоночные права на UPDATE
-- (см. supabase_schema.sql) её не включают.
alter table public.profiles add column if not exists referred_by text;
create index if not exists profiles_referred_by_idx on public.profiles (referred_by) where referred_by is not null;

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, consent_terms_at, consent_terms_version, consent_marketing, consent_marketing_at, created_at, referred_by)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'consent_terms_at')::bigint, 0),
    coalesce(new.raw_user_meta_data->>'consent_terms_version', ''),
    coalesce((new.raw_user_meta_data->>'consent_marketing')::boolean, false),
    (new.raw_user_meta_data->>'consent_marketing_at')::bigint,
    (extract(epoch from now()) * 1000)::bigint,
    nullif(left(lower(regexp_replace(coalesce(new.raw_user_meta_data->>'ref', ''), '[^a-zA-Z0-9_-]', '', 'g')), 32), '')
  );
  return new;
end;
$$;
