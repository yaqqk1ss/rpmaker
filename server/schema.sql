create extension if not exists "pgcrypto";

create table users (
  id            uuid primary key default gen_random_uuid(),
  email         text not null unique,
  password_hash text not null,
  name          text not null,
  avatar        text,
  plan          text not null default 'free' check (plan in ('free', 'pro')),
  pro_until     timestamptz,
  is_admin      boolean not null default false,
  banned        boolean not null default false,
  telegram      text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table daily_quota (
  user_id    uuid not null references users(id) on delete cascade,
  day        date not null default current_date,
  created    int  not null default 0,
  reset_paid boolean not null default false,
  primary key (user_id, day)
);

create table packs (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references users(id) on delete cascade,
  name          text not null default '',
  description   text not null default '',
  version       text not null,
  icon_key       text,
  hidden        boolean not null default false,
  locked        boolean not null default false,

  origin_pack_id uuid references packs(id) on delete set null,
  origin_hash    text,

  views         bigint not null default 0,
  downloads     bigint not null default 0,

  blocked       boolean not null default false,

  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  published_at  timestamptz
);
create index packs_owner_idx on packs(owner_id);
create index packs_public_idx on packs(hidden, blocked) where not hidden and not blocked;

create table pack_textures (
  pack_id    uuid not null references packs(id) on delete cascade,
  path       text not null,
  storage_key text not null,
  pixel_hash text,
  updated_at timestamptz not null default now(),
  primary key (pack_id, path)
);

create table pack_sounds (
  pack_id    uuid not null references packs(id) on delete cascade,
  path       text not null,
  storage_key text not null,
  updated_at timestamptz not null default now(),
  primary key (pack_id, path)
);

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

create table admin_actions (
  id          bigserial primary key,
  admin_id    uuid not null references users(id),
  action      text not null,
  target_type text not null,
  target_id   text not null,
  details     jsonb,
  created_at  timestamptz not null default now()
);

create table consent_log (
  id         bigserial primary key,
  user_id    uuid references users(id),
  choice     text not null check (choice in ('all', 'necessary', 'custom')),
  details    jsonb,
  created_at timestamptz not null default now()
);
