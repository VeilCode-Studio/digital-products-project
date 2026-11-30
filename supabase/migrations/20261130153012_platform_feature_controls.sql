begin;
create table public.platform_features (
 environment text not null check(environment in ('production','preview','development')),
 key text not null check(key in ('storefronts','assistants','research','domain_shopping')),
 enabled boolean not null default true, revision integer not null default 0 check(revision>=0),
 updated_at timestamptz not null default now(),updated_by uuid,
 primary key(environment,key)
);
create table public.platform_feature_audit (
 id uuid primary key default gen_random_uuid(),
 environment text not null,key text not null, enabled boolean not null,previous_enabled boolean not null,
 revision integer not null, actor_id uuid not null,reason text not null check(length(trim(reason)) between 3 and 300),
 created_at timestamptz not null default now(),foreign key(environment,key) references public.platform_features(environment,key)
);
create index platform_feature_audit_environment_time on public.platform_feature_audit(environment,created_at desc);
insert into public.platform_features(environment,key)
 select e,k from unnest(array['production','preview','development']) e cross join unnest(array['storefronts','assistants','research','domain_shopping']) k;
alter table public.platform_features enable row level security;
alter table public.platform_feature_audit enable row level security;
revoke all on public.platform_features,public.platform_feature_audit from public,anon,authenticated;
grant select,update on public.platform_features to service_role;
grant select,insert on public.platform_feature_audit to service_role;
create function public.set_platform_feature(p_environment text,p_key text,p_enabled boolean,p_revision integer,p_actor uuid,p_reason text)
 returns integer language plpgsql security invoker set search_path='' as $$
declare current public.platform_features%rowtype;
begin
 if p_actor is null or length(trim(p_reason)) not between 3 and 300 then raise exception using errcode='PT400',message='A verified actor and change reason are required.';end if;
 select * into current from public.platform_features where environment=p_environment and key=p_key for update;
 if not found or current.revision<>p_revision then raise exception using errcode='PT409',message='This feature changed. Reload before saving.';end if;
 if current.enabled=p_enabled then return current.revision;end if;
 update public.platform_features set enabled=p_enabled,revision=revision+1,updated_at=now(),updated_by=p_actor where environment=p_environment and key=p_key;
 insert into public.platform_feature_audit(environment,key,enabled,previous_enabled,revision,actor_id,reason) values(p_environment,p_key,p_enabled,current.enabled,current.revision+1,p_actor,trim(p_reason));
 return current.revision+1;
end $$;
revoke all on function public.set_platform_feature(text,text,boolean,integer,uuid,text) from public,anon,authenticated;
grant execute on function public.set_platform_feature(text,text,boolean,integer,uuid,text) to service_role;
commit;
