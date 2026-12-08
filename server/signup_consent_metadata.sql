-- Обновление handle_new_user(): согласия (условия/рассылка) теперь пишутся в profiles
-- сразу из metadata регистрации, одним INSERT — без отдельного authenticated UPDATE,
-- который не срабатывал, пока не было сессии (подтверждение почты).
-- Безопасно выполнять отдельно — таблицы не трогает, только пересоздаёт функцию триггера.
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, consent_terms_at, consent_terms_version, consent_marketing, consent_marketing_at, created_at)
  values (
    new.id, new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)),
    coalesce((new.raw_user_meta_data->>'consent_terms_at')::bigint, 0),
    coalesce(new.raw_user_meta_data->>'consent_terms_version', ''),
    coalesce((new.raw_user_meta_data->>'consent_marketing')::boolean, false),
    (new.raw_user_meta_data->>'consent_marketing_at')::bigint,
    (extract(epoch from now()) * 1000)::bigint
  );
  return new;
end;
$$;
