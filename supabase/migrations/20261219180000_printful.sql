-- Printful print-on-demand (lib/printful.ts), an installable app. Each workspace connects its own Printful
-- store over OAuth; tokens are stored encrypted (AES-256-GCM, lib/secret-box.ts) and only the server reads them.
-- Products made in the Printful builder keep their print design here; their variants point at Printful
-- catalogue variants through product_variants.supplier_sku ("printful:<catalog variant id>").
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts', 'popups', 'printful'));

create table public.printful_connections (
  store_id uuid primary key references public.stores(id) on delete cascade,
  printful_store_id bigint not null,
  printful_store_name text not null default '',
  access_token text not null,
  refresh_token text not null,
  expires_at timestamptz not null,
  -- Webhooks (v2): the secret that signs Printful's events, encrypted like the tokens.
  webhook_secret text,
  -- connected: working; reconnect: Printful refused the tokens and the owner must connect again.
  status text not null default 'connected' check (status in ('connected', 'reconnect')),
  -- Orders wait for the owner's approval before Printful charges for them.
  hold_orders boolean not null default false,
  last_error text check (last_error is null or length(last_error) <= 300),
  connected_by uuid,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.printful_connections enable row level security;
revoke all on public.printful_connections from public, anon, authenticated;
grant select, insert, update, delete on public.printful_connections to service_role;

create table public.printful_products (
  product_id text primary key references public.products(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  catalog_product_id integer not null,
  technique text not null check (length(technique) between 1 and 40),
  -- [{placement, url, position: {width, height, top, left}}]: the artwork and where it prints (inches).
  placements jsonb not null check (jsonb_typeof(placements) = 'array'),
  created_at timestamptz not null default now()
);
create index printful_products_store_idx on public.printful_products (store_id);
alter table public.printful_products enable row level security;
revoke all on public.printful_products from public, anon, authenticated;
grant select, insert, update, delete on public.printful_products to service_role;

alter table public.product_variants drop constraint if exists product_variants_cost_source_check;
alter table public.product_variants add constraint product_variants_cost_source_check
  check (cost_source is null or cost_source in ('manual', 'order', 'cj', 'printful'));

-- The Printful order an order's printed items went to, its last known status, and why it last failed.
alter table public.orders
  add column printful_order_id bigint,
  add column printful_status text check (printful_status is null or length(printful_status) <= 40),
  add column printful_error text check (printful_error is null or length(printful_error) <= 300),
  add column printful_attempts integer not null default 0 check (printful_attempts >= 0),
  add column printful_alerted_at timestamptz;
create index orders_printful_idx on public.orders (store_id, printful_status) where printful_status is not null;

commit;
