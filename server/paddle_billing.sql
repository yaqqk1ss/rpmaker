alter table public.profiles
  add column if not exists paddle_customer_id         text,
  add column if not exists paddle_subscription_id     text,
  add column if not exists paddle_subscription_status text,
  add column if not exists paddle_updated_at          timestamptz;

create index if not exists profiles_paddle_subscription_idx on public.profiles (paddle_subscription_id);

create or replace function public.self_set_plan(p_plan text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if p_plan <> 'free' then raise exception 'plan_is_managed_by_billing'; end if;
  update public.profiles set plan = 'free' where id = auth.uid();
end;
$$;
