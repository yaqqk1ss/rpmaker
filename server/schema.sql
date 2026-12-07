-- ============================================================================
-- RPMaker — схема будущего серверного backend'а (PostgreSQL).
--
-- Сейчас приложение полностью локальное: аккаунты, галерея, рейтинги, подписки
-- и т. д. живут в localStorage/IndexedDB браузера (см. src/lib/*.ts — authApi,
-- galleryApi, usePacks, followApi). Это НЕ подключено ни к какой базе данных —
-- файл ниже описывает, какие таблицы понадобятся, когда появится реальный
-- сервер (см. корневой README.md → «Что пока заглушка»).
--
-- Крупные бинарные данные (текстуры .png, звуки .ogg, скриншоты) сюда НЕ
-- кладутся как есть — для них нужно объектное хранилище (S3/R2/Supabase
-- Storage), а здесь только ссылка на объект (storage_key).
-- ============================================================================

create extension if not exists "pgcrypto"; -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- Пользователи и подписка — заменяет src/lib/auth.ts (authApi, User)
-- ---------------------------------------------------------------------------
create table users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,                 -- PBKDF2/argon2, см. src/lib/auth.ts
  name          text not null,
  avatar        text,                           -- data URL или storage_key аватара
  plan          text not null default 'free' check (plan in ('free', 'pro')),
  pro_until     timestamptz,                    -- срок подписки Pro (null = бессрочно/нет)
  is_admin      boolean not null default false,
  banned        boolean not null default false,
  telegram      text,                           -- для связи/поддержки
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- Лимит создания паков в день — заменяет canCreate()/resetQuota() в auth.ts
create table daily_quota (
  user_id    uuid not null references users(id) on delete cascade,
  day        date not null default current_date,
  created    int  not null default 0,          -- паков создано за день
  reset_paid boolean not null default false,    -- сброс лимита за €1 куплен на сегодня
  primary key (user_id, day)
);

-- ---------------------------------------------------------------------------
-- Паки — заменяет src/lib/packs.ts (Pack) и src/lib/gallery.ts (GalleryPack)
-- ---------------------------------------------------------------------------
create table packs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references users(id) on delete cascade,
  name          text not null default '',
  description   text not null default '',
  version       text not null,                  -- версия Java, напр. "1.21.4"
  icon_key       text,                           -- storage_key pack.png
  hidden        boolean not null default false,  -- скрыт из галереи (Pro)
  locked        boolean not null default false,  -- сверх дневного лимита — только скачивание

  -- если пак сохранён как копия чужого пака из галереи (saveFromGallery)
  origin_pack_id uuid references packs(id) on delete set null,
  origin_hash    text,                           -- fingerprint() пикселей — для проверки "без изменений"

  views         bigint not null default 0,
  downloads     bigint not null default 0,

  blocked       boolean not null default false,  -- снят с публикации модератором (не удаляет данные!)

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index packs_owner_idx on packs(owner_id);
create index packs_public_idx on packs(hidden, blocked) where not hidden and not blocked;

-- Текстуры пака (override по пути assets/minecraft/textures/<path>)
create table pack_textures (
  pack_id    uuid not null references packs(id) on delete cascade,
  path       text not null,                      -- напр. "block/stone.png"
  storage_key text not null,
  pixel_hash text,                                -- px из packs.ts — для сравнения "та же текстура"
  updated_at timestamptz not null default now(),
  primary key (pack_id, path)
);

-- Звуки пака (override по пути assets/minecraft/sounds/<path>, см. src/lib/sounds.ts) — Pro
create table pack_sounds (
  pack_id    uuid not null references packs(id) on delete cascade,
  path       text not null,                      -- напр. "entity/player/levelup.ogg"
  storage_key text not null,                      -- .ogg (Vorbis)
  updated_at timestamptz not null default now(),
  primary key (pack_id, path)
);

-- Скриншоты/фото пака для превью в галерее (вместо автогенерируемого превью).
-- Модерация ОБЯЗАТЕЛЬНА перед показом публике — см. «Правила публичных ресурспаков».
create table pack_screenshots (
  id          uuid primary key default gen_random_uuid(),
  pack_id     uuid not null references packs(id) on delete cascade,
  storage_key text not null,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  added_at    timestamptz not null default now(),
  reviewed_by uuid references users(id),
  reviewed_at timestamptz
);
create index pack_screenshots_pending_idx on pack_screenshots(pack_id) where status = 'pending';

-- ---------------------------------------------------------------------------
-- Рейтинги, просмотры, подписки — заменяет рейтинги/views в gallery.ts и social.ts
-- ---------------------------------------------------------------------------
create table ratings (
  pack_id    uuid not null references packs(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  stars      smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (pack_id, user_id)
);

create table follows (
  follower_id uuid not null references users(id) on delete cascade,
  followee_id uuid not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);

-- ---------------------------------------------------------------------------
-- Модерация и юр. согласия
-- ---------------------------------------------------------------------------
create table admin_actions (
  id          bigserial primary key,
  admin_id    uuid not null references users(id),
  action      text not null,                     -- 'ban_user' | 'block_pack' | 'review_screenshot' | ...
  target_type text not null,                      -- 'user' | 'pack' | 'screenshot'
  target_id   text not null,
  details     jsonb,
  created_at  timestamptz not null default now()
);

-- Лог согласия с куки/политикой (см. cookie-banner) — хранить минимально необходимое
create table consent_log (
  id         bigserial primary key,
  user_id    uuid references users(id),           -- null, если согласие дано до входа
  choice     text not null check (choice in ('all', 'necessary', 'custom')),
  details    jsonb,
  created_at timestamptz not null default now()
);
