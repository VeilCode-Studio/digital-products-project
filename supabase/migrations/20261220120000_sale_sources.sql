-- Where sales come from (Analytics): the arrival a checkout carried (lib/arrival.ts), and pop-up sign-ups
-- told apart from the storefront's own newsletter form.
begin;

alter table public.checkouts add column if not exists arrival jsonb;

alter table public.subscribers drop constraint if exists subscribers_source_check;
alter table public.subscribers add constraint subscribers_source_check
  check (source in ('free-download', 'manual', 'newsletter', 'popup'));

commit;
