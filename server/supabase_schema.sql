-- ============================================================================
-- RPMaker — схема Supabase (PostgreSQL + Auth + RLS). Версия 2 — заменяет
-- предыдущий файл целиком (тот был нормализован через Storage; этот проще:
-- текстуры/звуки/скриншоты хранятся как data URL прямо в jsonb-колонках паков —
-- ровно та же структура, что приложение уже использует локально, поэтому клиентский
-- код почти не меняется). Если ты уже выполнял старую версию — этот файл сам
-- снесёт старые таблицы перед созданием новых (см. DROP ниже), выполнять можно
-- и на чистом, и на уже заполненном старым вариантом проекте.
--
-- Как применить:
--  1. Dashboard → Authentication → Providers → Email → выключить «Confirm email»
--     (иначе после регистрации не будет сразу активной сессии — письма отправлять
--     пока некому и незачем).
--  2. Dashboard → SQL Editor → New query → вставить файл целиком → Run.
--  3. Project Settings → API → VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY в .env
--     (уже сделано).
--
-- Один админ-аккаунт закреплён по email в функции is_admin() — так же, как
-- ADMIN_EMAILS на фронте (src/lib/legal.ts).
-- ============================================================================

drop table if exists public.recovery_codes cascade;
drop table if exists public.pack_screenshots cascade;
drop table if exists public.pack_sounds cascade;
drop table if exists public.pack_textures cascade;
drop table if exists public.admin_actions cascade;
drop table if exists public.consent_log cascade;
drop table if exists public.ratings cascade;
drop table if exists public.follows cascade;
drop table if exists public.daily_quota cascade;
drop table if exists public.packs cascade;
drop table if exists public.profiles cascade;
drop function if exists public.is_admin() cascade;
drop function if exists public.handle_new_user() cascade;
drop function if exists public.check_and_record_quota() cascade;
drop function if exists public.check_and_record_quota_on_unlock() cascade;
drop function if exists public.self_set_plan(text) cascade;
drop function if exists public.admin_set_profile(uuid, text, boolean) cascade;
drop function if exists public.admin_remove_user(uuid) cascade;
drop function if exists public.self_delete_account() cascade;
drop function if exists public.increment_downloads(uuid) cascade;
drop function if exists public.increment_views(uuid) cascade;
drop function if exists public.admin_set_pack_blocked(uuid, boolean) cascade;
drop function if exists public.admin_review_screenshot(uuid, text, text) cascade;
drop function if exists public.self_reset_quota() cascade;
drop function if exists public.self_set_recovery_codes(text[]) cascade;

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Админ-проверка — единственный админ, захардкожен по email (не флаг в БД,
-- который можно случайно/злонамеренно переключить)
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select coalesce((auth.jwt() ->> 'email') = 'yarmolenkomax10@gmail.com', false);
$$;

-- ---------------------------------------------------------------------------
-- Профили — 1:1 с auth.users. Все временные метки — bigint (мс с эпохи), как и
-- везде в приложении (Date.now()), чтобы не городить конверсию timestamptz<->число.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  email                text not null,
  name                 text not null,
  avatar               text,                          -- data URL (PNG 160×160)
  plan                 text not null default 'free' check (plan in ('free', 'pro')),
  banned               boolean not null default false,
  telegram             text,
  consent_terms_at     bigint not null default 0,
  consent_terms_version text not null default '',
  consent_marketing    boolean not null default false,
  consent_marketing_at bigint,
  created_at           bigint not null,
  -- Paddle (заполняет только вебхук supabase/functions/paddle-webhook)
  paddle_customer_id         text,
  paddle_subscription_id     text,
  paddle_subscription_status text,
  paddle_updated_at          timestamptz,
  -- реферальная метка партнёра (см. server/referral.sql); из UPDATE-прав ниже исключена
  referred_by                text
);
create index profiles_paddle_subscription_idx on public.profiles (paddle_subscription_id);

-- автосоздание профиля сразу после регистрации в auth.users — имя и согласия берём
-- из supabase.auth.signUp({ options: { data: {...} } }) на клиенте (src/lib/auth.ts
-- authApi.register): так профиль пишется одним шагом даже если сессии ещё нет
-- (включено подтверждение почты) и отдельный authenticated UPDATE не нужен/невозможен.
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

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles enable row level security;
-- почта/telegram/согласия — не публичные данные: видит только сам владелец и админ
-- (ровно как было: «Публичные данные любого игрока — без почты», см. authApi.publicProfile)
create policy "profiles_self_read" on public.profiles for select using (auth.uid() = id);
create policy "profiles_admin_read" on public.profiles for select using (public.is_admin());
create policy "profiles_self_update" on public.profiles for update using (auth.uid() = id);

-- колоночные права: обычный пользователь не может сам поменять себе plan/banned —
-- это не технический обход, а осознанная граница (см. ответ в чате про читы)
revoke update on public.profiles from authenticated;
grant update (name, avatar, telegram, consent_terms_at, consent_terms_version, consent_marketing, consent_marketing_at)
  on public.profiles to authenticated;

-- Публичный, безопасный срез профиля — для публичной страницы игрока, галереи,
-- проверки занятости ника и т. п. security definer — функция всегда читает profiles
-- от имени владельца функции, минуя RLS, поэтому видно ВСЕХ пользователей (а не только
-- себя/админа, как через обычный select с RLS), но лишь те колонки, что в SELECT ниже —
-- почта и согласия сюда сознательно не включены. p_ids = null — вернуть все профили
-- (нужно для проверки занятости ника).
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

-- ---------------------------------------------------------------------------
-- Самостоятельная смена тарифа — только понижение до Free. Pro включает
-- вебхук Paddle (supabase/functions/paddle-webhook) по оплаченной подписке.
-- ---------------------------------------------------------------------------
create or replace function public.self_set_plan(p_plan text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  -- Pro выдаёт только вебхук Paddle (service-role); клиент может лишь перейти на Free
  if p_plan <> 'free' then raise exception 'plan_is_managed_by_billing'; end if;
  update public.profiles set plan = 'free' where id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Администрирование: смена тарифа/бана чужого аккаунта и удаление — только admin
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_profile(p_user_id uuid, p_plan text default null, p_banned boolean default null)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_user_id = auth.uid() and p_banned then raise exception 'forbidden'; end if;
  update public.profiles set
    plan = coalesce(p_plan, plan),
    banned = coalesce(p_banned, banned)
  where id = p_user_id;
end;
$$;

create or replace function public.admin_remove_user(p_user_id uuid)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_user_id = auth.uid() then raise exception 'forbidden'; end if;
  delete from auth.users where id = p_user_id; -- каскадом снесёт профиль/паки/оценки/подписки
end;
$$;

-- Самоудаление аккаунта (клиент сперва проверяет пароль через signInWithPassword)
create or replace function public.self_delete_account()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  delete from auth.users where id = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Коды восстановления пароля — альтернатива письму (приложение всё равно открывает
-- не свою страницу, а сайт в браузере, см. src/lib/auth.ts). Показываются пользователю
-- РОВНО ОДИН РАЗ при генерации (клиент), здесь хранится только sha256-хэш в hex —
-- даже компрометация базы не раскрывает сами коды. Сброс пароля по коду делает
-- Edge Function supabase/functions/reset-password (нужен service-role для смены пароля).
-- ---------------------------------------------------------------------------
create table public.recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  code_hash  text not null,
  used_at    bigint,
  created_at bigint not null
);
create index recovery_codes_user_idx on public.recovery_codes (user_id);
-- коды проверяет только Edge Function по service-role — обычному клиенту даже
-- хэши видеть незачем (RLS ничего не разрешает, политик нет вообще)
alter table public.recovery_codes enable row level security;

-- Генерация — только себе, только с подтверждённым паролем (проверка — на клиенте,
-- signInWithPassword перед вызовом, как и в self_delete_account). Старые коды сгорают:
-- новый комплект полностью заменяет предыдущий.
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

-- ---------------------------------------------------------------------------
-- Дневной лимит создания паков — реальная (не обходимая из консоли) защита:
-- проверка и инкремент живут в триггерах на саму таблицу packs, а не в клиенте.
-- ---------------------------------------------------------------------------
create table public.daily_quota (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  day        date not null default current_date,
  created    int  not null default 0,
  primary key (user_id, day)
);
alter table public.daily_quota enable row level security;
-- только чтение своей строки — запись НЕ разрешена напрямую (иначе можно было бы самому
-- выставить created в отрицательное число и обойти лимит); «сброс за RESET_PRICE» идёт
-- только через self_reset_quota() ниже, инкремент — только через триггеры на packs выше
create policy "quota_self_read" on public.daily_quota for select using (auth.uid() = user_id);
create policy "quota_admin_read" on public.daily_quota for select using (public.is_admin());

create or replace function public.self_reset_quota()
returns void
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.daily_quota (user_id, day, created) values (auth.uid(), current_date, 0)
  on conflict (user_id, day) do update set created = 0;
end;
$$;
-- Сброс лимита — платная разовая покупка Paddle (supabase/functions/paddle-webhook пишет в
-- daily_quota сервисным ключом напрямую). Клиенту эту функцию вызывать нельзя — иначе бесплатный
-- обход лимита.
revoke execute on function public.self_reset_quota() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Паки. textures/sounds/screenshots/extra/origin — jsonb с той же формой, что и
-- в src/lib/packs.ts (TextureEntry/SoundEntry/Screenshot), прямо как в localStorage.
-- ---------------------------------------------------------------------------
create table public.packs (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references public.profiles(id) on delete cascade,
  name         text not null default '',
  description  text not null default '',
  version      text not null,
  icon         text,                                  -- pack.png, data URL
  textures     jsonb not null default '{}'::jsonb,
  sounds       jsonb not null default '{}'::jsonb,
  screenshots  jsonb not null default '[]'::jsonb,
  extra        jsonb,
  hidden       boolean not null default false,
  locked       boolean not null default false,
  blocked      boolean not null default false,          -- снят модератором с публикации
  origin       jsonb,                                   -- {id, author, name, hash} | null
  views        bigint not null default 0,
  downloads    bigint not null default 0,
  created_at   bigint not null,
  updated_at   bigint not null,
  published_at bigint
);
create index packs_owner_idx on public.packs(owner_id);
create index packs_public_idx on public.packs(hidden, blocked) where not hidden and not blocked;
alter table public.packs enable row level security;

create policy "packs_public_read" on public.packs for select using (not hidden and not blocked);
create policy "packs_owner_read" on public.packs for select using (auth.uid() = owner_id);
create policy "packs_admin_read" on public.packs for select using (public.is_admin());
create policy "packs_owner_insert" on public.packs for insert with check (auth.uid() = owner_id);
create policy "packs_owner_update" on public.packs for update using (auth.uid() = owner_id);
create policy "packs_admin_update" on public.packs for update using (public.is_admin());
create policy "packs_owner_delete" on public.packs for delete using (auth.uid() = owner_id);
create policy "packs_admin_delete" on public.packs for delete using (public.is_admin());

-- колоночные права: владелец пака не может сам снять блокировку модератора и не может
-- накрутить себе views/downloads прямым UPDATE — это тоже не просто условность, см. ответ в чате
revoke update on public.packs from authenticated;
grant update (name, description, version, icon, textures, sounds, screenshots, extra, hidden, locked, origin, updated_at, published_at)
  on public.packs to authenticated;

-- Счётчики скачиваний/просмотров — атомарный инкремент чужого пака, доступный любому
-- (как и было: считаются без входа), но только пока пак реально виден в галерее
create or replace function public.increment_downloads(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.packs set downloads = downloads + 1 where id = p_id and not hidden and not blocked;
$$;
create or replace function public.increment_views(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.packs set views = views + 1 where id = p_id and not hidden and not blocked;
$$;

-- Модерация чужого пака — снять/вернуть публикацию и решение по скриншоту — только admin
create or replace function public.admin_set_pack_blocked(p_pack_id uuid, p_blocked boolean)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  update public.packs set blocked = p_blocked where id = p_pack_id;
end;
$$;

create or replace function public.admin_review_screenshot(p_pack_id uuid, p_shot_id text, p_status text)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('approved', 'rejected') then raise exception 'bad_status'; end if;
  update public.packs set screenshots = (
    select coalesce(jsonb_agg(case when elem->>'id' = p_shot_id then jsonb_set(elem, '{status}', to_jsonb(p_status)) else elem end), '[]'::jsonb)
    from jsonb_array_elements(coalesce(screenshots, '[]'::jsonb)) elem
  ) where id = p_pack_id;
end;
$$;

-- Проверка и списание дневного лимита при создании (locked=true — сохранено сверх
-- лимита «только для скачивания», слот не занимает, ни один триггер его не трогает)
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
create trigger packs_quota_check before insert on public.packs
  for each row execute function public.check_and_record_quota();

-- Та же проверка при «разблокировке» пака, сохранённого сверх лимита (locked: true -> false)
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
create trigger packs_quota_check_unlock before update on public.packs
  for each row execute function public.check_and_record_quota_on_unlock();

-- ---------------------------------------------------------------------------
-- Рейтинги и подписки
-- ---------------------------------------------------------------------------
create table public.ratings (
  pack_id    uuid not null references public.packs(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  stars      smallint not null check (stars between 1 and 5),
  created_at bigint not null,
  primary key (pack_id, user_id)
);
alter table public.ratings enable row level security;
create policy "ratings_read" on public.ratings for select using (true);
create policy "ratings_self_write" on public.ratings for all using (auth.uid() = user_id) with check (
  auth.uid() = user_id and not exists (select 1 from public.packs p where p.id = pack_id and p.owner_id = auth.uid())
);

create table public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  followee_id uuid not null references public.profiles(id) on delete cascade,
  created_at  bigint not null,
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
alter table public.follows enable row level security;
create policy "follows_read" on public.follows for select using (true);
create policy "follows_self_write" on public.follows for all using (auth.uid() = follower_id) with check (auth.uid() = follower_id);
