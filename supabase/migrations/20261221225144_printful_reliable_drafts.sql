begin;

alter table public.printful_products add column draft_request_key text;
create unique index printful_products_draft_request
  on public.printful_products (store_id, draft_request_key) where draft_request_key is not null;

create function public.create_printful_draft(
  p_store_id uuid, p_product_id text, p_request_key text, p_storefront_id uuid,
  p_product jsonb, p_variants jsonb, p_design jsonb
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  existing_id text;
  target_slug text := p_product->>'slug';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_store_id::text || ':' || p_request_key, 0));
  select product_id into existing_id from public.printful_products
  where store_id = p_store_id and draft_request_key = p_request_key;
  if found then return existing_id; end if;

  -- The membership trigger and the variant/design writes share this transaction.
  begin
    insert into public.products (id, store_id, storefront_id, slug, name, kind, status, theme, brand, page, policies, description)
    values (p_product_id, p_store_id, p_storefront_id, target_slug, p_product->>'name', 'physical', 'draft',
      p_product->>'theme', p_product->'brand', p_product->'page', p_product->'policies', p_product->>'description');
  exception when unique_violation then
    target_slug := rtrim(left(target_slug, 40), '-') || '-' || left(p_product_id, 8);
    insert into public.products (id, store_id, storefront_id, slug, name, kind, status, theme, brand, page, policies, description)
    values (p_product_id, p_store_id, p_storefront_id, target_slug, p_product->>'name', 'physical', 'draft',
      p_product->>'theme', p_product->'brand', p_product->'page', p_product->'policies', p_product->>'description');
  end;

  perform public.save_physical_store(p_store_id, p_product_id, 0, p_product || jsonb_build_object('slug', target_slug), p_variants);
  insert into public.printful_products (product_id, store_id, catalog_product_id, technique, placements, draft_request_key)
  values (p_product_id, p_store_id, (p_design->>'catalog_product_id')::integer,
    p_design->>'technique', p_design->'placements', p_request_key);
  update public.product_variants variant
  set unit_cost = (entry->>'unit_cost')::integer, cost_source = 'printful', cost_updated_at = now()
  from jsonb_array_elements(p_variants) entry
  where variant.store_id = p_store_id and variant.product_id = p_product_id
    and variant.id = (entry->>'id')::uuid and entry->>'unit_cost' is not null;
  return p_product_id;
end $$;

revoke all on function public.create_printful_draft(uuid, text, text, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.create_printful_draft(uuid, text, text, uuid, jsonb, jsonb, jsonb) to service_role;

-- Repair draft membership left behind by the old failed-create path. Leave published documents alone.
do $$
declare
  storefront record;
  missing_id text;
  repaired jsonb;
begin
  for storefront in
    select s.id, s.store_id, s.site_draft from public.storefronts s
    where s.deleted_at is null and exists (
      select 1 from jsonb_array_elements_text(
        case when jsonb_typeof(s.site_draft->'productIds') = 'array' then s.site_draft->'productIds' else '[]'::jsonb end
      ) member(id)
      where not exists (select 1 from public.products p where p.store_id = s.store_id and p.id = member.id)
    )
    for update
  loop
    repaired := storefront.site_draft;
    for missing_id in
      select member.id from jsonb_array_elements_text(storefront.site_draft->'productIds') member(id)
      where not exists (select 1 from public.products p where p.store_id = storefront.store_id and p.id = member.id)
    loop
      repaired := public.prune_storefront_product(repaired, missing_id);
    end loop;
    if repaired is distinct from storefront.site_draft then
      update public.storefronts set site_draft = repaired, revision = revision + 1 where id = storefront.id;
    end if;
  end loop;
end $$;

alter table public.printful_connections add column mockup_available_at timestamptz;

create table public.printful_mockup_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  input jsonb not null,
  status text not null default 'queued' check (status in ('queued', 'processing', 'completed', 'failed')),
  provider_task_id bigint,
  mockups jsonb not null default '[]',
  problem jsonb,
  attempts integer not null default 0,
  dispatched_at timestamptz,
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz not null default '-infinity',
  created_at timestamptz not null default now()
);
create index printful_mockup_jobs_created on public.printful_mockup_jobs(created_at);
alter table public.printful_mockup_jobs enable row level security;
revoke all on public.printful_mockup_jobs from public, anon, authenticated;
grant select, insert, update, delete on public.printful_mockup_jobs to service_role;

commit;
