begin;
create table public.storefronts (
 id uuid primary key default gen_random_uuid(), store_id uuid not null references public.stores(id),
 is_primary boolean not null default false, site_draft jsonb, site_published jsonb,
 revision integer not null default 0, published_at timestamptz, deleted_at timestamptz,
 created_at timestamptz not null default now(), unique(store_id,id)
);
create unique index storefronts_primary on public.storefronts(store_id) where is_primary and deleted_at is null;
create index storefronts_workspace on public.storefronts(store_id,created_at) where deleted_at is null;
alter table public.products add column storefront_id uuid;
alter table public.products add constraint products_storefront_workspace foreign key(store_id,storefront_id) references public.storefronts(store_id,id);
create index products_storefront on public.products(store_id,storefront_id) where deleted_at is null;
create table public.storefront_preview_links (
 id uuid primary key default gen_random_uuid(), store_id uuid not null, storefront_id uuid not null,
 token_hash text not null unique, created_at timestamptz not null default now(),
 expires_at timestamptz not null, revoked_at timestamptz,
 foreign key(store_id,storefront_id) references public.storefronts(store_id,id)
);
create index storefront_preview_site on public.storefront_preview_links(storefront_id);
alter table public.storefronts enable row level security;
alter table public.storefront_preview_links enable row level security;
revoke all on public.storefronts,public.storefront_preview_links from public,anon,authenticated;
grant all on public.storefronts,public.storefront_preview_links to service_role;

-- Backfill every existing design using its curated products, never the whole workspace when a selection exists.
do $$ declare s public.stores%rowtype; cfg jsonb; d jsonb; p jsonb; ids jsonb; joined jsonb;
begin
 for s in select * from public.stores where site_draft is not null or site_published is not null loop
  d:=null;p:=null;
  for cfg in select c from (values(s.site_draft),(s.site_published)) v(c) loop
   if cfg is null then continue; end if;
   select coalesce(jsonb_agg(distinct x),'[]'::jsonb) into ids from (
    select jsonb_array_elements_text(coalesce(cfg->'productIds',cfg->'featuredIds','[]')) x
    union select jsonb_array_elements_text(coalesce(c->'productIds','[]')) from jsonb_array_elements(coalesce(cfg->'collections','[]')) c
    union select cfg->>'heroProductId' where cfg->>'heroProductId' is not null
   ) chosen join public.products pr on pr.id=chosen.x and pr.store_id=s.id and pr.deleted_at is null;
   if ids='[]'::jsonb and not(cfg ? 'productIds') then select coalesce(jsonb_agg(pr.id),'[]') into ids from public.products pr where pr.store_id=s.id and pr.deleted_at is null; end if;
   cfg:=cfg||jsonb_build_object('id',s.id::text,'productIds',ids);
   if d is null and s.site_draft is not null then d:=cfg; else p:=cfg; end if;
  end loop;
  -- When only a published design existed, the first iteration belongs to published.
  if s.site_draft is null then p:=coalesce(p,d);d:=null; end if;
  insert into public.storefronts(id,store_id,is_primary,site_draft,site_published,revision,published_at) values(s.id,s.id,true,d,p,s.site_revision,s.site_published_at);
  select coalesce(jsonb_agg(distinct x),'[]') into joined from (select jsonb_array_elements_text(coalesce(d->'productIds','[]')) x union select jsonb_array_elements_text(coalesce(p->'productIds','[]')) x) q;
  update public.products set storefront_id=s.id where store_id=s.id and id in(select jsonb_array_elements_text(joined));
  update public.stores set site_draft=d,site_published=p where id=s.id;
 end loop;
end $$;

-- Keep legacy workspace URLs/settings compatible with the primary storefront.
create function public.sync_primary_storefront() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.is_primary then update public.stores set site_draft=case when new.deleted_at is null then new.site_draft else null end,site_published=case when new.deleted_at is null then new.site_published else null end,site_revision=new.revision,site_published_at=new.published_at,site_mode=coalesce(new.site_draft->>'mode',new.site_published->>'mode',site_mode) where id=new.store_id; end if;
 return new;
end $$;
create trigger storefront_primary_sync after insert or update on public.storefronts for each row execute function public.sync_primary_storefront();

create function public.save_storefront(p_store_id uuid,p_owner_id uuid,p_id uuid,p_revision integer,p_site jsonb,p_publish boolean) returns integer
language plpgsql security invoker set search_path='' as $$
declare f public.storefronts%rowtype; count_ids integer; begin
 if not exists(select 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id) then raise exception using errcode='PT403',message='Workspace access denied.'; end if;
 select * into f from public.storefronts where id=p_id and store_id=p_store_id and deleted_at is null for update;
 if not found then raise exception using errcode='PT404',message='Storefront not found.'; end if;
 if f.revision<>p_revision then raise exception using errcode='PT409',message='This storefront changed. Reload before saving.'; end if;
 perform 1 from public.products where store_id=p_store_id and id in(select jsonb_array_elements_text(p_site->'productIds')) for update;
 select count(*) into count_ids from public.products where store_id=p_store_id and deleted_at is null and id in(select jsonb_array_elements_text(p_site->'productIds')) and (storefront_id is null or storefront_id=p_id);
 if count_ids<>jsonb_array_length(p_site->'productIds') then raise exception using errcode='PT409',message='A product belongs to another storefront or is unavailable.'; end if;
 update public.products set storefront_id=p_id where store_id=p_store_id and id in(select jsonb_array_elements_text(p_site->'productIds'));
 update public.storefronts set site_draft=p_site,site_published=case when p_publish then p_site else site_published end,published_at=case when p_publish then now() else published_at end,revision=revision+1 where id=p_id;
 return p_revision+1;
end $$;

-- Catalog creation is automatic for every creator, including assistants and direct uploads.
create function public.attach_storefront_product() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.storefront_id is not null then
  update public.storefronts set site_draft=jsonb_set(site_draft,'{productIds}',coalesce(site_draft->'productIds','[]')||jsonb_build_array(new.id)),revision=revision+1 where id=new.storefront_id and store_id=new.store_id and deleted_at is null and site_draft is not null;
  if not found then raise exception using errcode='PT409',message='Save an active storefront draft before adding products.'; end if;
 end if;
 return new;
end $$;
create trigger product_storefront_attach after insert on public.products for each row execute function public.attach_storefront_product();

create or replace function public.prune_storefront_product(config jsonb,target text) returns jsonb language sql immutable security invoker set search_path='' as $$
 select case when config is null then null else config||jsonb_build_object(
 'heroProductId',case when config->>'heroProductId'=target then null else config->>'heroProductId' end,
 'productIds',coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(config->'productIds','[]')) e where e#>>'{}'<>target),'[]'::jsonb),
 'featuredIds',coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(config->'featuredIds','[]')) e where e#>>'{}'<>target),'[]'::jsonb),
 'collections',coalesce((select jsonb_agg(c||jsonb_build_object('productIds',coalesce((select jsonb_agg(e) from jsonb_array_elements(coalesce(c->'productIds','[]')) e where e#>>'{}'<>target),'[]'::jsonb))) from jsonb_array_elements(coalesce(config->'collections','[]')) c),'[]'::jsonb)) end;
$$;
create or replace function public.delete_store_product(p_store_id uuid,p_product_id text,p_revision integer,p_confirm_name text) returns boolean language plpgsql security invoker set search_path='' as $$
declare p public.products%rowtype; begin
 select * into p from public.products where store_id=p_store_id and id=p_product_id and kind='physical' and deleted_at is null for update;
 if not found then raise exception using errcode='PT404',message='This product was not found.'; end if;
 if p.revision<>p_revision then raise exception using errcode='PT409',message='This product changed. Reload before deleting.'; end if;
 if p.name<>p_confirm_name then raise exception using errcode='PT400',message='Confirm the exact product name.'; end if;
 update public.products set deleted_at=now(),status='draft',revision=revision+1,preview_draft=null,preview_updated_at=null where store_id=p_store_id and id=p_product_id;
 update public.storefronts set site_draft=public.prune_storefront_product(site_draft,p_product_id),site_published=case when site_published->>'mode'='spotlight' and site_published->>'heroProductId'=p_product_id then null else public.prune_storefront_product(site_published,p_product_id) end,revision=revision+1 where store_id=p_store_id and deleted_at is null and (site_draft->'productIds' ? p_product_id or site_published->'productIds' ? p_product_id);
 return true;
end $$;

alter table public.store_domains add column storefront_id uuid;
alter table public.store_domains add constraint store_domains_storefront_workspace foreign key(store_id,storefront_id) references public.storefronts(store_id,id);
update public.store_domains d set storefront_id=s.id from public.storefronts s where d.store_id=s.store_id and s.is_primary and d.product_id is null;
drop index public.store_domains_site_unique;
create unique index store_domains_site_unique on public.store_domains(storefront_id) where storefront_id is not null;

revoke all on function public.sync_primary_storefront(),public.attach_storefront_product(),public.save_storefront(uuid,uuid,uuid,integer,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.sync_primary_storefront(),public.attach_storefront_product(),public.save_storefront(uuid,uuid,uuid,integer,jsonb,boolean) to service_role;
commit;
