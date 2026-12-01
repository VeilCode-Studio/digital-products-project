-- Newsletter sign-ups from a storefront's newsletter block (lib/subscribers.ts subscribeNewsletter).
-- Double opt-in: the form only stores a confirmation link (hash) and emails it; marketing consent is
-- recorded when the person confirms, so nobody joins a list by having their address typed in.
begin;

alter table public.subscribers drop constraint if exists subscribers_source_check;
alter table public.subscribers add constraint subscribers_source_check
  check (source in ('free-download', 'manual', 'newsletter'));

alter table public.subscribers
  add column confirm_token_hash text unique,
  add column confirm_expires_at timestamptz;

commit;
