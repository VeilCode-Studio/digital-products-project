-- Stock counts per variant. Null means the variant isn't counted and never sells out.
begin;

alter table public.product_variants
  add column if not exists stock integer check (stock is null or stock between 0 and 1000000);

-- The editor sends each variant's stock with the count it loaded (stock_seen). Paid orders lower the
-- count while the editor is open, so a save only writes the count the owner actually changed.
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

revoke all on function public.save_physical_store(uuid, text, integer, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.save_physical_store(uuid, text, integer, jsonb, jsonb) to service_role;

-- A paid physical order lowers the counted stock of what it bought, once: orders are inserted once
-- per Stripe session. Stock never goes below zero, and a problem here never loses the order.
create or replace function public.take_order_stock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.kind = 'physical' and jsonb_typeof(new.physical_snapshot->'items') = 'array' then
    begin
      update public.product_variants variant
      set stock = greatest(variant.stock - taken.quantity, 0)
      from (
        select (item->>'variantId')::uuid as variant_id, sum((item->>'quantity')::integer) as quantity
        from jsonb_array_elements(new.physical_snapshot->'items') item
        where item->>'variantId' ~ '^[0-9a-fA-F-]{36}$' and item->>'quantity' ~ '^[0-9]{1,4}$'
        group by 1
      ) taken
      where variant.id = taken.variant_id and variant.store_id = new.store_id and variant.stock is not null;
    exception when others then
      raise warning 'Could not lower stock for order %: %', new.id, sqlerrm;
    end;
  end if;
  return new;
end;
$$;

revoke all on function public.take_order_stock() from public, anon, authenticated;

drop trigger if exists orders_take_stock on public.orders;
create trigger orders_take_stock after insert on public.orders
  for each row execute function public.take_order_stock();

commit;
