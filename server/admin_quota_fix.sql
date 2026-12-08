-- Фикс: админ-аккаунт (ADMIN_EMAILS) на клиенте всегда показывается как Pro (src/lib/auth.ts),
-- но серверные триггеры дневного лимита проверяли только реальный profiles.plan — у админа
-- он так и остаётся 'free' (кнопка "Сделать Pro" в админке скрыта для своего же аккаунта),
-- поэтому после 2 паков в день сервер бросал quota_exceeded, хотя UI показывал "2 из 10".
-- Безопасно выполнить в SQL Editor на уже работающей базе — ничего не удаляет, только
-- переопределяет две функции.

create or replace function public.check_and_record_quota()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v_plan text;
  v_limit int;
  v_created int;
begin
  if new.locked then return new; end if;
  select plan into v_plan from public.profiles where id = new.owner_id;
  v_limit := case when v_plan = 'pro' or public.is_admin() then 10 else 2 end;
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
  v_limit int;
  v_created int;
begin
  if old.locked and not new.locked then
    select plan into v_plan from public.profiles where id = new.owner_id;
    v_limit := case when v_plan = 'pro' or public.is_admin() then 10 else 2 end;
    insert into public.daily_quota (user_id, day, created) values (new.owner_id, current_date, 0)
      on conflict (user_id, day) do nothing;
    select created into v_created from public.daily_quota where user_id = new.owner_id and day = current_date for update;
    if v_created >= v_limit then raise exception 'quota_exceeded'; end if;
    update public.daily_quota set created = created + 1 where user_id = new.owner_id and day = current_date;
  end if;
  return new;
end;
$$;
