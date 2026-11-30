begin;
set local role service_role;
do $$
declare original public.platform_features; actor uuid:=gen_random_uuid(); count_before integer; rev integer; denied boolean:=false;
begin
 if has_table_privilege('anon','public.platform_features','select') or has_table_privilege('authenticated','public.platform_feature_audit','insert') or has_function_privilege('authenticated','public.set_platform_feature(text,text,boolean,integer,uuid,text)','execute') then raise exception 'Platform settings exposed to browser roles';end if;
 if has_table_privilege('service_role','public.platform_feature_audit','update') or has_table_privilege('service_role','public.platform_feature_audit','delete') then raise exception 'Audit is mutable';end if;
 select * into original from public.platform_features where environment='preview' and key='storefronts';
 select count(*) into count_before from public.platform_feature_audit;
 rev:=public.set_platform_feature('preview','storefronts',not original.enabled,original.revision,actor,'Transactional verification');
 if rev<>original.revision+1 or (select count(*) from public.platform_feature_audit)<>count_before+1 then raise exception 'Setting and audit were not atomic';end if;
 if not exists(select 1 from public.platform_feature_audit where actor_id=actor and previous_enabled=original.enabled and enabled<>original.enabled) then raise exception 'Audit lost actor or state';end if;
 begin perform public.set_platform_feature('preview','storefronts',original.enabled,original.revision,actor,'Stale attempt');exception when sqlstate 'PT409' then denied:=true;end;
 if not denied then raise exception 'Stale write accepted';end if;
 if (select count(*) from public.platform_feature_audit)<>count_before+1 then raise exception 'Rejected write changed history';end if;
end $$;
rollback;
