begin;
alter table public.products add column deleted_at timestamptz;
alter table public.mcp_uploads alter column product_id drop not null;
alter table public.mcp_connections drop constraint mcp_connections_scopes_check;
alter table public.mcp_connections add constraint mcp_connections_scopes_check check(scopes <@ array['read','research','build','manage']::text[] and cardinality(scopes)>=1);

-- Remove references without removing product/order history. Service-only helpers.
create function public.prune_storefront_product(config jsonb, target text) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select case when config is null then null else config || jsonb_build_object(
  'heroProductId',case when config->>'heroProductId'=target then null else config->>'heroProductId' end,
  'featuredIds',coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(config->'featuredIds','[]')) e where e#>>'{}'<>target),'[]'::jsonb),
  'collections',coalesce((select jsonb_agg(c || jsonb_build_object('productIds',coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(c->'productIds','[]')) e where e#>>'{}'<>target),'[]'::jsonb))) from jsonb_array_elements(coalesce(config->'collections','[]')) c),'[]'::jsonb)
 ) end;
$$;
revoke all on function public.prune_storefront_product(jsonb,text) from public,anon,authenticated;
grant execute on function public.prune_storefront_product(jsonb,text) to service_role;

create function public.delete_store_product(p_store_id uuid,p_product_id text,p_revision integer,p_confirm_name text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare p public.products%rowtype;
begin
 select * into p from public.products where store_id=p_store_id and id=p_product_id and kind='physical' and deleted_at is null for update;
 if not found then raise exception using errcode='PT404',message='This store was not found.'; end if;
 if p.revision<>p_revision then raise exception using errcode='PT409',message='This store changed. Reload before deleting.'; end if;
 if p.name<>p_confirm_name then raise exception using errcode='PT400',message='Type the store name to confirm deletion.'; end if;
 update public.products set deleted_at=now(),status='draft',revision=revision+1,preview_draft=null,preview_updated_at=null where store_id=p_store_id and id=p_product_id;
 update public.stores set
  site_draft=public.prune_storefront_product(site_draft,p_product_id),
  site_published=case when site_published->>'mode'='spotlight' and site_published->>'heroProductId'=p_product_id then null else public.prune_storefront_product(site_published,p_product_id) end,
  site_revision=site_revision+1
 where id=p_store_id and (site_draft is not null or site_published is not null);
 return true;
end;
$$;
revoke all on function public.delete_store_product(uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.delete_store_product(uuid,text,integer,text) to service_role;
commit;
