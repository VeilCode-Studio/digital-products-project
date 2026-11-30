-- Runs entirely in a rollback transaction against staging; creates no persistent fixture records.
begin;
set local role service_role;
do $$
declare workspace public.stores; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); p text:=gen_random_uuid()::text; q text:=gen_random_uuid()::text; cfg jsonb; rev integer; denied boolean;
begin
 select * into workspace from public.stores where owner_user_id is not null limit 1;
 if workspace.id is null then raise exception 'Owned fixture workspace required'; end if;
 if has_table_privilege('anon','public.storefronts','select') or has_table_privilege('authenticated','public.storefront_preview_links','select') or has_function_privilege('authenticated','public.save_storefront(uuid,uuid,uuid,integer,jsonb,boolean)','execute') then raise exception 'Client grant exposed'; end if;
 cfg:=jsonb_build_object('id',a,'mode','catalog','name','Transactional fixture','productIds','[]'::jsonb);
 insert into public.storefronts(id,store_id,site_draft) values(a,workspace.id,cfg),(b,workspace.id,cfg||jsonb_build_object('id',b));
 insert into public.products(id,store_id,storefront_id,name,slug) values(p,workspace.id,a,'Member fixture','test-'||p);
 if not (select site_draft->'productIds' ? p and revision=1 from public.storefronts where id=a) then raise exception 'Insert did not attach membership atomically'; end if;
 insert into public.products(id,store_id,name,slug) values(q,workspace.id,'Standalone fixture','test-'||q);
 select site_draft into cfg from public.storefronts where id=a;
 cfg:=jsonb_set(cfg,'{productIds}',jsonb_build_array(p,q));
 rev:=public.save_storefront(workspace.id,workspace.owner_user_id,a,1,cfg,false);
 if rev<>2 or (select storefront_id from public.products where id=q)<>a then raise exception 'Save did not claim selected standalone'; end if;
 denied:=false;
 begin perform public.save_storefront(workspace.id,workspace.owner_user_id,b,0,cfg||jsonb_build_object('id',b),false); exception when sqlstate 'PT409' then denied:=true; end;
 if not denied then raise exception 'Cross-storefront claim accepted'; end if;
 denied:=false;
 begin perform public.save_storefront(workspace.id,workspace.owner_user_id,a,1,cfg,false); exception when sqlstate 'PT409' then denied:=true; end;
 if not denied then raise exception 'Stale revision accepted'; end if;
 denied:=false;
 begin perform public.save_storefront(workspace.id,gen_random_uuid(),a,2,cfg,false); exception when sqlstate 'PT403' then denied:=true; end;
 if not denied then raise exception 'Foreign owner accepted'; end if;
 update public.storefronts set deleted_at=now() where id=b;
 denied:=false;
 begin insert into public.products(id,store_id,storefront_id,name,slug) values(gen_random_uuid()::text,workspace.id,b,'Removed target','test-'||gen_random_uuid()); exception when sqlstate 'PT409' then denied:=true; end;
 if not denied then raise exception 'Deleted storefront accepted a new product'; end if;
end $$;
rollback;
