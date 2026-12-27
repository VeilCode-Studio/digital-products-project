-- Google Merchant Center (lib/google-merchant.ts), an installable app. Each workspace connects its own Google
-- account over OAuth; tokens are stored encrypted (AES-256-GCM, lib/secret-box.ts) and only the server reads
-- them. Product statuses are read from Google each time and never stored.
-- Only adds two tables and the app's key. Apply to the PREVIEW project first, verify, then production.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts', 'popups', 'printful', 'pinterest', 'email_automations', 'google_merchant'));

create table public.google_merchant_connections (
  store_id uuid primary key references public.stores(id) on delete cascade,
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  -- When Google says the approval itself ends (7 days while PodStore's Google app is in Testing); null when it doesn't.
  refresh_expires_at timestamptz,
  scopes text[] not null default '{}',
  -- connected: working; reconnect: Google refused the tokens and the owner must connect again.
  status text not null default 'connected' check (status in ('connected', 'reconnect')),
  last_error text check (last_error is null or length(last_error) <= 300),
  connected_by uuid,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.google_merchant_connections enable row level security;
revoke all on public.google_merchant_connections from public, anon, authenticated;
grant select, insert, update, delete on public.google_merchant_connections to service_role;

-- Which Merchant Center account each storefront is linked to. A Merchant Center account has one website, so
-- one storefront per account within a workspace.
create table public.google_merchant_storefronts (
  storefront_id uuid primary key references public.storefronts(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  account_id text check (account_id is null or account_id ~ '^[0-9]{1,20}$'),
  account_name text check (account_name is null or length(account_name) <= 200),
  -- Google's website check: an HTML tag's code, or an HTML file's name. Shown on the storefront's home page.
  verify_code text check (verify_code is null or length(verify_code) <= 200),
  -- The address claimed in Merchant Center, to notice when the storefront moves to another one.
  website text check (website is null or length(website) <= 500),
  claimed_at timestamptz,
  data_source text check (data_source is null or data_source ~ '^accounts/[0-9]+/dataSources/[0-9]+$'),
  -- True only for a data source PodStore created, the only kind it may change or remove.
  data_source_ours boolean not null default false,
  last_fetch_at timestamptz,
  updated_at timestamptz not null default now()
);
create unique index google_merchant_storefronts_account_idx on public.google_merchant_storefronts (store_id, account_id) where account_id is not null;
alter table public.google_merchant_storefronts enable row level security;
revoke all on public.google_merchant_storefronts from public, anon, authenticated;
grant select, insert, update, delete on public.google_merchant_storefronts to service_role;

commit;
