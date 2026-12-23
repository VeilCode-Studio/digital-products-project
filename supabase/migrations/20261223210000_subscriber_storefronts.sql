-- One person, several of a workspace's shops (lib/subscribers.ts). subscribers holds one row per address,
-- with the first storefront they joined. When someone already on the list signs up on another storefront,
-- that shop gets a row here: pending until they press the button in its email, then confirmed.
-- Unsubscribing removes these rows, so nothing comes back if they subscribe again later.
-- Apply to the PREVIEW project first, verify, then production.
begin;

create table public.subscriber_storefronts (
  subscriber_id uuid not null references public.subscribers(id) on delete cascade,
  storefront_id uuid not null,
  store_id uuid not null references public.stores(id) on delete cascade,
  consent_text text check (consent_text is null or length(consent_text) <= 500),
  confirmed_at timestamptz,
  -- A pending confirmation (hash only); cleared once confirmed.
  confirm_token_hash text unique,
  confirm_expires_at timestamptz,
  last_sent_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (subscriber_id, storefront_id),
  foreign key (store_id, storefront_id) references public.storefronts(store_id, id) on delete cascade
);
create index subscriber_storefronts_store on public.subscriber_storefronts (store_id, storefront_id);

alter table public.subscriber_storefronts enable row level security;
revoke all on public.subscriber_storefronts from public, anon, authenticated;
grant select, insert, update, delete on public.subscriber_storefronts to service_role;

commit;
