-- Run a sale once (lib/sales.ts): one offer, one code and one end time behind a pop-up, a countdown, an
-- announcement, an email and a short link. The parts read the sale while it runs, so nothing in a storefront's
-- saved design changes and its own announcement returns when the sale is over.
--
-- Discount codes can also be limited to a storefront, a collection or products. Those are checked by PodStore in
-- the shopper's bag and again at checkout; they have no Stripe promotion code, so the box on Stripe's page refuses
-- them. Existing codes keep scope 'all' and keep working in that box as they do now.
begin;

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid not null references public.storefronts(id) on delete cascade,
  name text not null check (length(name) between 1 and 60),
  percent_off integer check (percent_off is null or percent_off between 1 and 90),
  amount_off integer check (amount_off is null or amount_off > 0),
  currency text check (currency is null or currency in ('usd', 'gbp')),
  scope text not null default 'storefront' check (scope in ('storefront', 'collection', 'products')),
  -- The collection's id inside the storefront's saved design.
  collection_id text check (collection_id is null or length(collection_id) between 1 and 100),
  product_ids text[] not null default '{}' check (cardinality(product_ids) <= 100),
  code text not null check (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and length(code) between 3 and 24),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  -- The owner's time zone, for the dates written in its words.
  time_zone text not null default 'UTC' check (length(time_zone) <= 60),
  -- draft: being prepared; on: started by the owner (it runs between starts_at and ends_at); stopped: ended early.
  status text not null default 'draft' check (status in ('draft', 'on', 'stopped')),
  -- Where it appears: popup, countdown, announcement, email, link.
  parts text[] not null default '{}' check (parts <@ array['popup', 'countdown', 'announcement', 'email', 'link']),
  announcement text not null default '' check (length(announcement) <= 180),
  countdown_label text not null default '' check (length(countdown_label) <= 80),
  -- The pop-up gives the code only after an email sign-up.
  email_first boolean not null default false,
  created_by text not null default 'owner' check (created_by in ('owner', 'assistant')),
  started_at timestamptz,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((percent_off is null) <> (amount_off is null)),
  check (amount_off is null or currency is not null),
  check (ends_at > starts_at),
  check (scope <> 'collection' or collection_id is not null),
  check (scope <> 'products' or cardinality(product_ids) > 0)
);
create index sales_store_idx on public.sales (store_id, created_at desc);
create index sales_on_idx on public.sales (storefront_id, ends_at) where status = 'on';

alter table public.sales enable row level security;
revoke all on public.sales from public, anon, authenticated;
grant select, insert, update, delete on public.sales to service_role;

-- One sale at a time in a storefront, however it is started or changed.
create or replace function public.one_sale_at_a_time() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.status = 'on' then
    perform pg_advisory_xact_lock(hashtextextended('sale:' || new.storefront_id::text, 0));
    if exists (select 1 from public.sales s where s.storefront_id = new.storefront_id and s.id <> new.id
      and s.status = 'on' and s.starts_at < new.ends_at and s.ends_at > new.starts_at) then
      raise exception 'Another sale runs in this storefront at that time' using errcode = 'PT409';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.one_sale_at_a_time() from public, anon, authenticated;
create trigger one_sale_at_a_time before insert or update of status, starts_at, ends_at, storefront_id on public.sales
  for each row execute function public.one_sale_at_a_time();

-- Each part belongs to its sale and goes with it.
alter table public.popup_campaigns add column sale_id uuid unique references public.sales(id) on delete cascade;
alter table public.email_campaigns add column sale_id uuid unique references public.sales(id) on delete cascade;
-- What the email told people about the sale, kept when it is sent, so a later change can be pointed out.
alter table public.email_campaigns add column sale_facts jsonb;
-- A link opens the sale while it runs, and its storefront once the sale is gone.
alter table public.short_links add column sale_id uuid references public.sales(id) on delete set null;
alter table public.sales add column link_id uuid references public.short_links(id) on delete set null;
create index short_links_sale_idx on public.short_links (sale_id) where sale_id is not null;

alter table public.discount_codes
  alter column stripe_coupon_id drop not null,
  alter column stripe_promotion_code_id drop not null,
  add column scope text not null default 'all' check (scope in ('all', 'storefront', 'collection', 'products')),
  add column storefront_id uuid references public.storefronts(id) on delete cascade,
  add column collection_id text check (collection_id is null or length(collection_id) between 1 and 100),
  add column product_ids text[] not null default '{}' check (cardinality(product_ids) <= 100),
  add column starts_at timestamptz,
  add column sale_id uuid unique references public.sales(id) on delete cascade,
  -- A code for everything lives in Stripe; a limited one never does.
  add constraint discount_codes_limited_check check (
    (scope = 'all' and stripe_coupon_id is not null and stripe_promotion_code_id is not null and storefront_id is null and sale_id is null)
    or (scope <> 'all' and stripe_coupon_id is null and stripe_promotion_code_id is null and storefront_id is not null)),
  add constraint discount_codes_limited_collection_check check (scope <> 'collection' or collection_id is not null),
  add constraint discount_codes_limited_products_check check (scope <> 'products' or cardinality(product_ids) > 0);
create index discount_codes_storefront_idx on public.discount_codes (storefront_id) where storefront_id is not null;

-- The limited code a bag was priced with, so its open checkouts can be closed when the sale stops or changes.
alter table public.checkouts add column discount_code text check (discount_code is null or length(discount_code) <= 24);
create index checkouts_discount_code_idx on public.checkouts (store_id, discount_code, created_at desc) where discount_code is not null;

commit;
