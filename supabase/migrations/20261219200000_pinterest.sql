-- Pinterest (lib/pinterest.ts), an installable app. Each workspace connects its own Pinterest account over
-- OAuth; tokens are stored encrypted (AES-256-GCM, lib/secret-box.ts) and only the server reads them.
--
-- Pinterest's developer guidelines forbid storing data read from its API ("call the API each time"), so
-- nothing here keeps trends, audience insights or Pin analytics. What is kept is the merchant's own
-- configuration, the Pins they wrote and approved, and the delivery record of conversion events we sent.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts', 'popups', 'printful', 'pinterest'));

create table public.pinterest_connections (
  store_id uuid primary key references public.stores(id) on delete cascade,
  pinterest_user_id text not null check (length(pinterest_user_id) between 1 and 40),
  username text not null default '' check (length(username) <= 100),
  account_type text not null default '' check (length(account_type) <= 20),
  -- The scopes Pinterest granted, so the dashboard can say what still needs approving.
  scopes text[] not null default '{}',
  access_token text not null,
  refresh_token text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  -- connected: working; reconnect: Pinterest refused the tokens and the owner must connect again.
  status text not null default 'connected' check (status in ('connected', 'reconnect')),
  -- Most Pins the scheduler publishes for this workspace in a day (merchant-approved Pins only).
  daily_pin_limit integer not null default 10 check (daily_pin_limit between 1 and 25),
  last_error text check (last_error is null or length(last_error) <= 300),
  connected_by uuid,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.pinterest_connections enable row level security;
revoke all on public.pinterest_connections from public, anon, authenticated;
grant select, insert, update, delete on public.pinterest_connections to service_role;

-- Per-storefront settings: each storefront is its own website to Pinterest (a custom domain, or the
-- /sites/<id> subpath on the platform), so verification, the tag and conversions are kept apart.
create table public.pinterest_storefronts (
  storefront_id uuid primary key references public.storefronts(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  -- The content of <meta name="p:domain_verify">, from Pinterest's "Claim website" screen.
  verify_code text check (verify_code is null or verify_code ~ '^[A-Za-z0-9]{8,64}$'),
  save_button boolean not null default false,
  tag_id text check (tag_id is null or tag_id ~ '^[0-9]{10,16}$'),
  ad_account_id text check (ad_account_id is null or ad_account_id ~ '^[0-9]{6,20}$'),
  -- The Conversions API token from Ads Manager, encrypted; never sent to a browser.
  conversion_token text,
  updated_at timestamptz not null default now()
);
create index pinterest_storefronts_store_idx on public.pinterest_storefronts (store_id);
alter table public.pinterest_storefronts enable row level security;
revoke all on public.pinterest_storefronts from public, anon, authenticated;
grant select, insert, update, delete on public.pinterest_storefronts to service_role;

-- One row per conversion event we owe Pinterest. The unique key makes repeated webhook deliveries and job
-- retries send a purchase at most once; no customer details are kept here.
create table public.pinterest_events (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid not null references public.storefronts(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  checkout_id uuid,
  event_name text not null check (event_name in ('checkout')),
  event_id text not null check (length(event_id) between 1 and 64),
  value_minor integer check (value_minor is null or value_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  test boolean not null default false,
  -- The shopper's browser carried a Pinterest click id (_epik) at checkout: our one defined attribution rule.
  click_id boolean not null default false,
  attempts integer not null default 0 check (attempts >= 0),
  http_status integer,
  message text check (message is null or length(message) <= 300),
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (storefront_id, event_name, event_id)
);
create index pinterest_events_store_idx on public.pinterest_events (store_id, created_at desc);
create index pinterest_events_retry_idx on public.pinterest_events (status, created_at) where status in ('pending', 'failed');
alter table public.pinterest_events enable row level security;
revoke all on public.pinterest_events from public, anon, authenticated;
grant select, insert, update, delete on public.pinterest_events to service_role;

-- Pins the merchant writes in PodStore. Nothing is published until the merchant approves that Pin and its
-- time (approved_at/approved_by), as Pinterest's developer guidelines require.
create table public.pinterest_pins (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete set null,
  product_id text references public.products(id) on delete set null,
  image_url text not null check (image_url ~ '^https://' and length(image_url) <= 2048),
  title text not null default '' check (length(title) <= 100),
  description text not null default '' check (length(description) <= 800),
  alt_text text not null default '' check (length(alt_text) <= 500),
  link text not null check (link ~ '^https?://' and length(link) <= 2048),
  board_id text check (board_id is null or board_id ~ '^[0-9]{1,30}$'),
  board_name text check (board_name is null or length(board_name) <= 180),
  campaign text check (campaign is null or length(campaign) <= 60),
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_at timestamptz,
  approved_at timestamptz,
  approved_by uuid,
  pin_id text check (pin_id is null or pin_id ~ '^[0-9]{1,30}$'),
  -- The same picture to the same address: one live Pin each (see the unique index below).
  content_key text not null check (length(content_key) = 64),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text check (last_error is null or length(last_error) <= 300),
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check (status = 'draft' or status = 'cancelled' or (approved_at is not null and scheduled_at is not null and board_id is not null))
);
create unique index pinterest_pins_live_content on public.pinterest_pins (store_id, content_key)
  where status in ('scheduled', 'publishing', 'published');
create index pinterest_pins_store_idx on public.pinterest_pins (store_id, created_at desc);
create index pinterest_pins_due_idx on public.pinterest_pins (scheduled_at) where status = 'scheduled';
alter table public.pinterest_pins enable row level security;
revoke all on public.pinterest_pins from public, anon, authenticated;
grant select, insert, update, delete on public.pinterest_pins to service_role;

commit;
