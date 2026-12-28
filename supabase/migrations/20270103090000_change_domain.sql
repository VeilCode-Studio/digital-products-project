-- Changing a store's domain (lib/domain-move.ts). A store can now have one address (primary), one domain being set
-- up to replace it (next) and any number of old ones that send shoppers to the current address (previous).
-- Every existing domain becomes its store's primary, so nothing changes until a merchant changes a domain.
begin;

alter table public.store_domains
  add column role text not null default 'primary' check (role in ('primary', 'next', 'previous')),
  -- When it first worked. A pending domain with a date here has stopped working, rather than never having started.
  add column connected_at timestamptz,
  -- What the last check found missing: its DNS records, or the secure connection.
  add column problem text check (problem in ('records', 'https'));
update public.store_domains set connected_at = coalesce(checked_at, created_at) where status = 'active';

-- One address and one replacement per store, instead of one domain.
alter table public.store_domains drop constraint store_domains_store_id_product_id_key;
drop index public.store_domains_site_unique;
create unique index store_domains_site_role on public.store_domains (storefront_id, role)
  where storefront_id is not null and role <> 'previous';
create unique index store_domains_product_role on public.store_domains (store_id, product_id, role)
  where product_id is not null and role <> 'previous';
create index store_domains_store on public.store_domains (store_id);

-- A sender being moved to another domain: it keeps sending from the old one until the new one is verified.
alter table public.email_senders add column moving jsonb check (moving is null or jsonb_typeof(moving) = 'object');

-- Moves a store to one of its own working domains, or to its PodStore address (p_to null), in one step: shoppers
-- are never without an address. The domain it leaves is kept, and sends them on.
create function public.switch_store_domain(p_store_id uuid, p_storefront_id uuid, p_product_id text, p_to uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (p_storefront_id is null) = (p_product_id is null) then raise exception 'Choose one store' using errcode = '22023'; end if;
  perform 1 from public.store_domains
    where store_id = p_store_id and storefront_id is not distinct from p_storefront_id and product_id is not distinct from p_product_id
    order by id for update;
  if p_to is not null and not exists (
    select 1 from public.store_domains where id = p_to and store_id = p_store_id and status = 'active'
      and storefront_id is not distinct from p_storefront_id and product_id is not distinct from p_product_id
  ) then raise exception 'Domain is not ready' using errcode = '22023'; end if;
  update public.store_domains set role = 'previous'
    where store_id = p_store_id and storefront_id is not distinct from p_storefront_id and product_id is not distinct from p_product_id
      and role = 'primary' and id is distinct from p_to;
  update public.store_domains set role = 'primary' where id = p_to and store_id = p_store_id;
end $$;
revoke all on function public.switch_store_domain(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.switch_store_domain(uuid, uuid, text, uuid) to service_role;
commit;
