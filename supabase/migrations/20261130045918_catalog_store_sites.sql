begin;
alter table public.stores add column site_mode text check(site_mode in ('spotlight','catalog'));
alter table public.stores add column site_draft jsonb;
alter table public.stores add column site_published jsonb;
alter table public.stores add column site_revision integer not null default 0;
alter table public.stores add column site_published_at timestamptz;
-- NULL product_id denotes the whole storefront; product assignments remain unchanged.
alter table public.store_domains alter column product_id drop not null;
create unique index store_domains_site_unique on public.store_domains(store_id) where product_id is null;
alter table public.checkouts add column cart_snapshot jsonb;
alter table public.orders add column cart_snapshot jsonb;
alter table public.checkouts drop constraint checkouts_kind_fields;
alter table public.checkouts add constraint checkouts_kind_fields check (
 (cart_snapshot is not null and cart_snapshot->>'version'='1') or
 (case kind when 'digital' then stripe_price_id is not null and product_snapshot is not null else variant_id is not null and physical_snapshot is not null end)
);
create table public.cart_downloads (
 id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id),
 store_id uuid not null references public.stores(id), product_id text not null,
 product_snapshot jsonb not null, token_hash text not null unique, expires_at timestamptz not null,
 download_count integer not null default 0 check(download_count between 0 and 5),
 unique(order_id,product_id), foreign key(store_id,product_id) references public.products(store_id,id)
);
alter table public.cart_downloads enable row level security;
revoke all on public.cart_downloads from public,anon,authenticated;
grant all on public.cart_downloads to service_role;
create function public.consume_cart_download(p_hash text) returns setof public.cart_downloads
language sql security invoker set search_path='' as $$
 update public.cart_downloads set download_count=download_count+1
 where token_hash=p_hash and expires_at>now() and download_count<5
 and exists(select 1 from public.orders o where o.id=order_id and o.cancelled_at is null and (o.refunded_amount is null or o.refunded_amount<o.amount_total))
 returning *;
$$;
revoke all on function public.consume_cart_download(text) from public,anon,authenticated;
grant execute on function public.consume_cart_download(text) to service_role;
commit;
