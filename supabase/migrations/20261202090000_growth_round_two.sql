-- Growth round two: email campaigns to subscribers, bag reminders for abandoned carts, and
-- affiliate links. (The bag's order bump lives in the storefront's own settings, so it needs no table.)
begin;

-- Email campaigns (lib/campaigns.ts): one email written in the dashboard and sent to every subscriber
-- who agreed to marketing emails. Each send is recorded once per subscriber, so a retried send never
-- emails anyone twice.
create table public.email_campaigns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  subject text not null check (length(subject) between 1 and 150),
  body text not null check (length(body) between 1 and 10000),
  button_label text check (button_label is null or length(button_label) between 1 and 40),
  button_url text check (button_url is null or (length(button_url) <= 500 and button_url ~ '^https://')),
  status text not null default 'draft' check (status in ('draft', 'sending', 'sent')),
  recipients integer not null default 0 check (recipients >= 0),
  sent_count integer not null default 0 check (sent_count >= 0),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index email_campaigns_store_idx on public.email_campaigns (store_id, created_at desc);

create table public.email_campaign_sends (
  campaign_id uuid not null references public.email_campaigns(id) on delete cascade,
  subscriber_id uuid not null references public.subscribers(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (campaign_id, subscriber_id)
);

-- Affiliates (lib/affiliates.ts): a creator's link (/via/<code>) sets a cookie, and the checkouts it
-- leads to are tagged with the code so sales and commission can be credited to them.
create table public.affiliates (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  -- Lowercase letters and digits, single hyphens between them. Unique across the whole domain.
  code text not null unique check (code ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(code) between 3 and 32),
  name text not null check (length(name) between 1 and 80),
  email text check (email is null or (email = lower(email) and length(email) between 3 and 254 and position('@' in email) > 1)),
  commission_percent integer not null check (commission_percent between 1 and 90),
  -- Where the link lands: a product, a storefront, or (both null) the store's home page.
  product_id text references public.products(id) on delete set null,
  storefront_id uuid references public.storefronts(id) on delete set null,
  active boolean not null default true,
  clicks integer not null default 0 check (clicks >= 0),
  last_clicked_at timestamptz,
  -- Commission the owner has already paid out, so the page can show what is still owed.
  paid_out integer not null default 0 check (paid_out >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index affiliates_store_idx on public.affiliates (store_id, created_at desc);

create function public.record_affiliate_click(p_affiliate_id uuid)
returns void language sql set search_path = '' as $$
  update public.affiliates set clicks = clicks + 1, last_clicked_at = now() where id = p_affiliate_id and active;
$$;

-- On checkouts: the affiliate the shopper came through, and the address they gave in the bag for one
-- reminder if they don't finish (with the time it was sent, so it is only ever sent once).
alter table public.checkouts
  add column affiliate_code text check (affiliate_code is null or affiliate_code ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  add column reminder_email text check (reminder_email is null or (reminder_email = lower(reminder_email) and length(reminder_email) between 3 and 254 and position('@' in reminder_email) > 1)),
  add column reminder_sent_at timestamptz;
create index checkouts_affiliate_idx on public.checkouts (store_id, affiliate_code, created_at desc) where affiliate_code is not null;

alter table public.email_campaigns enable row level security;
alter table public.email_campaign_sends enable row level security;
alter table public.affiliates enable row level security;
revoke all on public.email_campaigns, public.email_campaign_sends, public.affiliates from public, anon, authenticated;
revoke all on function public.record_affiliate_click(uuid) from public, anon, authenticated;

commit;
