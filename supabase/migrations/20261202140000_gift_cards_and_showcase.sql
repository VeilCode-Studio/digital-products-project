-- Growth round three: products showcased in email campaigns, and gift cards.
begin;

-- Products shown in a campaign email, in the order the owner picked them (up to 3).
alter table public.email_campaigns
  add column product_ids text[] not null default '{}' check (cardinality(product_ids) <= 3);

-- Gift cards (lib/gift-cards.ts). Each live card is a single-use Stripe promotion code worth its
-- balance, in the account that takes the store's payments. When part of a card is spent, the same code
-- is issued again for what's left, so a shopper keeps one code until the balance runs out.
create table public.gift_cards (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid references public.storefronts(id) on delete set null,
  -- Null until the card is issued (a bought card waits for its payment).
  code text check (code is null or (code ~ '^[A-Z0-9]+(-[A-Z0-9]+)*$' and length(code) between 6 and 24)),
  initial_amount integer not null check (initial_amount between 100 and 100000),
  balance integer not null check (balance >= 0),
  currency text not null check (currency in ('usd', 'gbp')),
  status text not null check (status in ('pending', 'active', 'used', 'disabled')),
  source text not null check (source in ('purchase', 'owner')),
  recipient_name text check (recipient_name is null or length(recipient_name) <= 80),
  recipient_email text check (recipient_email is null or (recipient_email = lower(recipient_email) and length(recipient_email) between 3 and 254 and position('@' in recipient_email) > 1)),
  sender_name text check (sender_name is null or length(sender_name) <= 80),
  message text check (message is null or length(message) <= 500),
  buyer_email text check (buyer_email is null or length(buyer_email) <= 254),
  note text check (note is null or length(note) <= 120),
  stripe_session_id text unique,
  stripe_coupon_id text,
  stripe_promotion_code_id text,
  stripe_account_id text,
  livemode boolean not null default false,
  issued_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, code)
);
create index gift_cards_store_idx on public.gift_cards (store_id, created_at desc);
create index gift_cards_promotion_idx on public.gift_cards (stripe_promotion_code_id) where stripe_promotion_code_id is not null;

-- One row per order that spent part of a card, so a retried webhook never takes the amount twice.
create table public.gift_card_redemptions (
  id uuid primary key default gen_random_uuid(),
  gift_card_id uuid not null references public.gift_cards(id) on delete cascade,
  stripe_session_id text not null unique,
  amount integer not null check (amount > 0),
  created_at timestamptz not null default now()
);
create index gift_card_redemptions_card_idx on public.gift_card_redemptions (gift_card_id, created_at desc);

alter table public.gift_cards enable row level security;
alter table public.gift_card_redemptions enable row level security;
revoke all on public.gift_cards, public.gift_card_redemptions from public, anon, authenticated;

commit;
