-- Store details entered once per storefront (lib/store-details.ts), merchants' own CJ accounts
-- (lib/cj-connections.ts), and moving a draft single-product store into a storefront.
--
-- A product keeps the full copy of its policies, so every page, checkout and feed reads what it always did.
-- What changes is where the copy comes from: the storefront's details, except the ones a product set itself.
begin;

-- { policies: { sellerName, …, extra }, shipping: 'supplier' | 'free' | 'rates' }
alter table public.storefronts add column if not exists selling_details jsonb not null default '{}'::jsonb
  check (jsonb_typeof(selling_details) = 'object');
alter table public.products
  -- The details this product sets itself: policy names, and 'shipping' for the delivery rule.
  add column if not exists own_details text[] not null default '{}',
  -- Who pays US delivery for this product. Null follows the account's setting (stores.shipping_settings).
  add column if not exists us_shipping text check (us_shipping is null or us_shipping in ('supplier', 'free', 'rates'));

create or replace function public.store_detail_keys() returns text[] language sql immutable set search_path = '' as $$
  select array['sellerName','sellerAddress','governingLaw','processingDays','returnWindowDays','returnShippingPaidBy',
    'refundDays','lostParcelDays','responseTime','extra'];
$$;

-- Which of a storefront's details these policies differ on. Unfinished policies hold form defaults, so only
-- what someone typed counts there.
create or replace function public.differing_store_details(p_policies jsonb, p_details jsonb) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(entry.key order by entry.key), '{}') from jsonb_each(coalesce(p_details, '{}'::jsonb)) entry
  where entry.key = any(public.store_detail_keys())
    and case when p_policies ? 'version'
      then coalesce(p_policies->entry.key, case entry.key when 'extra' then '{}'::jsonb else '""'::jsonb end) is distinct from entry.value
      else entry.key in ('sellerName','sellerAddress','governingLaw','extra')
        and coalesce(p_policies->entry.key, 'null'::jsonb) not in ('null'::jsonb, '""'::jsonb, '{}'::jsonb)
        and p_policies->entry.key is distinct from entry.value end;
$$;

-- A product's policies with the storefront's details filled in, except its own. Dated today when that changes them.
create or replace function public.merge_store_details(p_policies jsonb, p_details jsonb, p_own text[]) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  before jsonb := coalesce(p_policies, '{}'::jsonb);
  merged jsonb;
begin
  select (before - 'version' - 'updatedAt') || coalesce(jsonb_object_agg(entry.key, entry.value), '{}'::jsonb) into merged
  from jsonb_each(coalesce(p_details, '{}'::jsonb)) entry
  where entry.key = any(public.store_detail_keys()) and not entry.key = any(coalesce(p_own, '{}'));
  if before ? 'version' and merged = before - 'version' - 'updatedAt' then return before; end if;
  if coalesce(merged->>'sellerName', '') <> '' and coalesce(merged->>'governingLaw', '') <> ''
    and jsonb_typeof(merged->'processingDays'->'min') = 'number' and jsonb_typeof(merged->'processingDays'->'max') = 'number'
    and jsonb_typeof(merged->'returnWindowDays') = 'number' and jsonb_typeof(merged->'refundDays') = 'number'
    and jsonb_typeof(merged->'lostParcelDays') = 'number' and coalesce(merged->>'returnShippingPaidBy', '') in ('customer', 'store') then
    return merged || jsonb_build_object('version', 1, 'updatedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD'));
  end if;
  return merged;
end $$;

-- Every storefront product follows its storefront's details, however it was made or joined.
create or replace function public.follow_store_details() returns trigger language plpgsql set search_path = '' as $$
declare
  details jsonb;
  joined boolean := tg_op = 'INSERT';
begin
  if new.storefront_id is null or new.kind <> 'physical' then return new; end if;
  if tg_op = 'UPDATE' then joined := old.storefront_id is distinct from new.storefront_id; end if;
  select selling_details into details from public.storefronts where id = new.storefront_id and store_id = new.store_id;
  if coalesce(details->'policies', '{}'::jsonb) = '{}'::jsonb then
    -- The first finished product gives a storefront without details its own, so they're never typed twice.
    if new.policies ? 'version' then
      update public.storefronts set selling_details = coalesce(selling_details, '{}'::jsonb)
        || jsonb_build_object('policies', new.policies - 'version' - 'updatedAt')
      where id = new.storefront_id and store_id = new.store_id;
    end if;
  else
    select coalesce(array_agg(distinct key order by key), '{}') into new.own_details
    from unnest(coalesce(new.own_details, '{}') || public.differing_store_details(new.policies, details->'policies')) key;
    new.policies := public.merge_store_details(new.policies, details->'policies', new.own_details);
  end if;
  if joined and new.us_shipping is null and not 'shipping' = any(new.own_details) then new.us_shipping := details->>'shipping'; end if;
  return new;
end $$;
create or replace trigger products_follow_store_details before insert or update of policies, storefront_id on public.products
  for each row execute function public.follow_store_details();

-- Saves a storefront's details and brings every product that follows them up to date, all or nothing.
-- p_seen is what the merchant was looking at, so two tabs can't overwrite each other.
create or replace function public.save_store_details(p_store_id uuid, p_storefront_id uuid, p_seen jsonb, p_details jsonb)
returns integer language plpgsql set search_path = '' as $$
declare changed integer;
begin
  perform 1 from public.storefronts where id = p_storefront_id and store_id = p_store_id and deleted_at is null and selling_details = p_seen for update;
  if not found then raise exception using errcode = 'PT409', message = 'These details changed since they were loaded.'; end if;
  update public.storefronts set selling_details = p_details where id = p_storefront_id and store_id = p_store_id;
  update public.products p set
    policies = public.merge_store_details(p.policies, p_details->'policies', p.own_details),
    us_shipping = case when 'shipping' = any(p.own_details) then p.us_shipping else p_details->>'shipping' end,
    revision = p.revision + 1, updated_at = now()
  where p.store_id = p_store_id and p.storefront_id = p_storefront_id and p.kind = 'physical' and p.deleted_at is null
    and (public.merge_store_details(p.policies, p_details->'policies', p.own_details) is distinct from p.policies
      or (not 'shipping' = any(p.own_details) and p.us_shipping is distinct from p_details->>'shipping'));
  get diagnostics changed = row_count;
  return changed;
end $$;

-- A draft single-product store becomes a product of a storefront. Its content stays; nothing is copied.
create or replace function public.move_store_to_storefront(p_store_id uuid, p_product_id text, p_storefront_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform 1 from public.storefronts where id = p_storefront_id and store_id = p_store_id and deleted_at is null and site_draft is not null for update;
  if not found then raise exception using errcode = 'PT404', message = 'Storefront not found.'; end if;
  update public.products set storefront_id = p_storefront_id, revision = revision + 1, updated_at = now()
  where id = p_product_id and store_id = p_store_id and storefront_id is null and status = 'draft' and deleted_at is null;
  if not found then raise exception using errcode = 'PT409', message = 'Only a draft single-product store can move.'; end if;
  update public.storefronts set revision = revision + 1, site_draft = jsonb_set(site_draft, '{productIds}',
    coalesce(site_draft->'productIds', '[]'::jsonb) || jsonb_build_array(p_product_id))
  where id = p_storefront_id and store_id = p_store_id and not coalesce(site_draft->'productIds', '[]'::jsonb) ? p_product_id;
end $$;

-- As before, plus the product's own details and delivery rule when the save names them.
create or replace function public.save_physical_store(p_store_id uuid, p_product_id text, p_revision integer, p_product jsonb, p_variants jsonb)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_revision integer;
begin
  if jsonb_typeof(p_variants) is distinct from 'array' then
    raise exception 'variants must be an array' using errcode = '22023';
  end if;

  update public.products set
    name = p_product->>'name', slug = p_product->>'slug', tagline = p_product->>'tagline',
    status = p_product->>'status', theme = p_product->>'theme', brand = p_product->'brand', page = p_product->'page',
    policies = p_product->'policies', shipping_profile_id = (p_product->>'shipping_profile_id')::uuid,
    own_details = case when p_product ? 'own_details' then array(select jsonb_array_elements_text(p_product->'own_details')) else own_details end,
    us_shipping = case when p_product ? 'us_shipping' then p_product->>'us_shipping' else us_shipping end,
    revision = revision + 1, updated_at = now()
  where id = p_product_id and store_id = p_store_id and kind = 'physical' and revision = p_revision
  returning revision into v_revision;
  if v_revision is null then
    -- PostgREST answers PT409 with HTTP 409.
    raise exception 'This store changed since it was loaded.' using errcode = 'PT409';
  end if;

  -- Variants removed in the editor. Checkouts and orders keep their own copy of what was bought.
  delete from public.product_variants variant
  where variant.store_id = p_store_id and variant.product_id = p_product_id
    and variant.id not in (select (entry->>'id')::uuid from jsonb_array_elements(p_variants) entry);

  insert into public.product_variants as variant (id, store_id, product_id, position, options, sku, price_amount,
    compare_at_amount, image_path, active, supplier_url, supplier_sku, stock, updated_at)
  select (entry->>'id')::uuid, p_store_id, p_product_id, (item.ord - 1)::integer, entry->'options', entry->>'sku',
    (entry->>'price_amount')::integer, (entry->>'compare_at_amount')::integer, entry->>'image_path',
    (entry->>'active')::boolean, entry->>'supplier_url', entry->>'supplier_sku', (entry->>'stock')::integer, now()
  from jsonb_array_elements(p_variants) with ordinality as item(entry, ord)
  on conflict (id) do update set position = excluded.position, options = excluded.options, sku = excluded.sku,
    price_amount = excluded.price_amount, compare_at_amount = excluded.compare_at_amount, image_path = excluded.image_path,
    active = excluded.active, supplier_url = excluded.supplier_url, supplier_sku = excluded.supplier_sku, updated_at = now()
  where variant.store_id = excluded.store_id and variant.product_id = excluded.product_id;

  -- Stock the owner changed: the value sent differs from the value the editor loaded.
  update public.product_variants variant set stock = (entry->>'stock')::integer
  from jsonb_array_elements(p_variants) entry
  where variant.id = (entry->>'id')::uuid and variant.store_id = p_store_id and variant.product_id = p_product_id
    and coalesce(entry->'stock', 'null'::jsonb) is distinct from coalesce(entry->'stock_seen', 'null'::jsonb);

  if (select count(*) from public.product_variants where store_id = p_store_id and product_id = p_product_id) <> jsonb_array_length(p_variants) then
    raise exception 'A variant belongs to another product.' using errcode = '42501';
  end if;
  return v_revision;
end;
$$;

-- A merchant's own CJ account. The key and token are encrypted (lib/secret-box.ts); only the server reads them.
create table if not exists public.cj_connections (
  store_id uuid primary key references public.stores(id) on delete cascade,
  api_key text not null,
  access_token text,
  token_expires_at timestamptz,
  -- The last four characters, so the merchant can tell which key is connected.
  key_hint text not null default '' check (length(key_hint) <= 8),
  status text not null default 'connected' check (status in ('connected', 'reconnect')),
  last_error text check (last_error is null or length(last_error) <= 300),
  connected_by uuid,
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.cj_connections enable row level security;
revoke all on public.cj_connections from public, anon, authenticated;
grant select, insert, update, delete on public.cj_connections to service_role;

-- Existing storefronts: what most of their products say becomes the storefront's details, and any product that
-- differs keeps its own. Live products win over drafts. No product's policies change here.
with finished as (
  select p.storefront_id, p.policies, p.status = 'published' as live
  from public.products p join public.storefronts s on s.id = p.storefront_id
  where p.kind = 'physical' and p.deleted_at is null and p.policies ? 'version' and s.deleted_at is null and s.selling_details = '{}'::jsonb
), chosen as (
  select f.* from finished f where f.live or not exists (select 1 from finished other where other.storefront_id = f.storefront_id and other.live)
), votes as (
  select c.storefront_id, entry.key, mode() within group (order by entry.value) as value
  from chosen c cross join lateral jsonb_each(c.policies) entry where entry.key = any(public.store_detail_keys())
  group by c.storefront_id, entry.key
), details as (
  select storefront_id, jsonb_object_agg(key, value) as policies from votes group by storefront_id
)
update public.storefronts s set selling_details = jsonb_build_object('policies', d.policies) from details d where d.storefront_id = s.id;

update public.products p set own_details = public.differing_store_details(p.policies, s.selling_details->'policies')
from public.storefronts s
where s.id = p.storefront_id and p.kind = 'physical' and p.deleted_at is null
  and public.differing_store_details(p.policies, s.selling_details->'policies') <> '{}';

revoke all on function public.store_detail_keys(), public.differing_store_details(jsonb, jsonb), public.merge_store_details(jsonb, jsonb, text[]),
  public.follow_store_details(), public.save_store_details(uuid, uuid, jsonb, jsonb), public.move_store_to_storefront(uuid, text, uuid),
  public.save_physical_store(uuid, text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.store_detail_keys(), public.differing_store_details(jsonb, jsonb), public.merge_store_details(jsonb, jsonb, text[]),
  public.follow_store_details(), public.save_store_details(uuid, uuid, jsonb, jsonb), public.move_store_to_storefront(uuid, text, uuid),
  public.save_physical_store(uuid, text, integer, jsonb, jsonb) to service_role;

commit;
