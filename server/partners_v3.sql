alter table public.partner_ledger drop constraint if exists partner_ledger_referred_id_fkey;
alter table public.partner_ledger
  add constraint partner_ledger_referred_id_fkey
  foreign key (referred_id) references public.profiles(id) on delete cascade;

delete from public.partner_ledger where referred_id is null and kind in ('signup', 'pro');
