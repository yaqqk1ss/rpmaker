-- Оплата через Paddle: тариф выдаёт только вебхук (supabase/functions/paddle-webhook).
-- Выполнить один раз в Supabase → SQL Editor на уже существующей базе.
-- (Для чистой установки то же самое уже есть в supabase_schema.sql.)

alter table public.profiles
  add column if not exists paddle_customer_id         text,
  add column if not exists paddle_subscription_id     text,
  add column if not exists paddle_subscription_status text,
  -- occurred_at последнего применённого события — защита от событий не по порядку
  add column if not exists paddle_updated_at          timestamptz;

create index if not exists profiles_paddle_subscription_idx on public.profiles (paddle_subscription_id);

-- Клиент больше не может включить себе Pro: только перейти на Free.
-- Pro ставит вебхук через service-role ключ (обходит RLS и колоночные права).
-- Новые paddle_* колонки не входят в grant update для authenticated — клиент их не меняет.
create or replace function public.self_set_plan(p_plan text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_plan <> 'free' then raise exception 'plan_is_managed_by_billing'; end if;
  update public.profiles set plan = 'free' where id = auth.uid();
end;
$$;
