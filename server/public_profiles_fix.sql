-- ============================================================================
-- Патч: имена/аватарки авторов в галерее показывались как "?" (и публичный
-- профиль автора — "не найден") у всех, кроме админ-аккаунта.
--
-- Причина: public_profiles был обычным view. Ожидалось, что он читает
-- profiles с правами владельца view (минуя RLS) для ЛЮБОГО вызывающего —
-- но на практике это не сработало для обычных аккаунтов (RLS на profiles
-- всё равно их обрезал до "видно только себя/админу"), поэтому запрос
-- возвращал пусто для чужих id, а клиент тихо подставлял "?" на пустом месте.
--
-- Фикс: заменили view на security definer SQL-функцию — такая функция
-- ГАРАНТИРОВАННО читает profiles от имени её владельца, независимо от того,
-- кто её вызвал (тот же приём уже использовался для is_admin()).
--
-- Применить: Supabase Dashboard → SQL Editor → New query → вставить целиком → Run.
-- Ничего не удаляет и не трогает существующие данные — можно гонять повторно.
-- ============================================================================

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
