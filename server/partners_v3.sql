-- Партнёрка, часть 3. Выполнять ПОСЛЕ partners_v2.sql. Безопасно перезапускать.
--
-- Если приглашённый удаляет аккаунт, партнёр теряет всё, что этот человек принёс (регистрацию и Pro).
-- Раньше при удалении ссылка на приглашённого просто обнулялась, а деньги оставались — и после повторной
-- регистрации по той же ссылке начислялось ещё раз.
--
-- Если партнёр уже вывел эти деньги, баланс «к выплате» просто остаётся 0 (partner_stats не показывает минус),
-- а новые начисления сначала гасят этот долг: доступно = заработано − заявки − выплачено.

alter table public.partner_ledger drop constraint if exists partner_ledger_referred_id_fkey;
alter table public.partner_ledger
  add constraint partner_ledger_referred_id_fkey
  foreign key (referred_id) references public.profiles(id) on delete cascade;

-- начисления за уже удалённых людей (referred_id стал null) — снять; корректировки 'adjust' не трогаем
delete from public.partner_ledger where referred_id is null and kind in ('signup', 'pro');
