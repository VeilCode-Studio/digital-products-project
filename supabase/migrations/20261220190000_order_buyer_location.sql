-- Where each buyer is (country, and US state / region), from Stripe's checkout address. Used to report tax
-- collected by place and to warn a merchant as their sales approach a place's registration threshold.
alter table public.orders add column if not exists buyer_country text;
alter table public.orders add column if not exists buyer_region text;
create index if not exists orders_store_buyer_location_idx on public.orders (store_id, buyer_country, buyer_region, created_at);
