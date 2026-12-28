-- Channels (/admin/channels): what a merchant has connected each store's website to, remembered with the address
-- it was connected at, so a new domain shows which connections need another look.
-- Only adds: a table and two empty columns. Codes saved earlier stay where they are and keep working.
begin;

-- Google Search Console, per storefront or single-product store.
create table public.search_console_sites (
  store_id uuid not null references public.stores(id) on delete cascade,
  -- A storefront or product id.
  place text not null check (length(place) between 1 and 100),
  -- Google's HTML tag code or HTML file name, shown on the store's home page.
  code text check (code is null or code ~ '^[A-Za-z0-9_.-]{12,110}$'),
  -- The address the merchant says they added in Search Console, and when.
  website text check (website is null or length(website) <= 300),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (store_id, place)
);
alter table public.search_console_sites enable row level security;
revoke all on public.search_console_sites from public, anon, authenticated;
grant select, insert, update, delete on public.search_console_sites to service_role;

-- The address Pinterest last said is claimed, and when.
alter table public.pinterest_storefronts
  add column if not exists website text check (website is null or length(website) <= 300),
  add column if not exists claimed_at timestamptz;

commit;
