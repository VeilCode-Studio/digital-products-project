create table public.billing_config (
  livemode boolean primary key,
  enabled boolean not null default false,
  prices jsonb not null default '{}'::jsonb,
  portal_configuration text,
  grow_portal_configuration text,
  founder_coupon text,
  automatic_tax boolean not null default false
);
insert into public.billing_config(livemode) values(false),(true);
create table public.workspace_billing (
  store_id uuid not null references public.stores(id),
  livemode boolean not null,
  customer_id text,
  subscription_id text,
  plan text not null default 'build' check(plan in ('build','launch','grow')),
  status text not null default 'none',
  interval text check(interval in ('month','year')),
  trial_used boolean not null default false,
  trial_end timestamptz,
  paid_through timestamptz,
  cancel_at_period_end boolean not null default false,
  risk_hold boolean not null default false,
  last_observed_at timestamptz not null default '-infinity',
  created_at timestamptz not null default now(),
  primary key(store_id,livemode),
  unique(customer_id,livemode), unique(subscription_id,livemode)
);
create table public.billing_checkouts (
  store_id uuid not null,
  livemode boolean not null,
  id uuid not null default gen_random_uuid(),
  owner_id uuid not null,
  plan text not null check(plan in ('launch','grow')),
  interval text not null check(interval in ('month','year')),
  price_id text not null,
  coupon_id text,
  trial_days integer not null check(trial_days in (0,14)),
  stripe_session_id text,
  state text not null default 'pending' check(state in ('pending','open','complete','expired')),
  created_at timestamptz not null default now(),
  primary key(store_id,livemode), unique(id),
  foreign key(store_id,livemode) references public.workspace_billing(store_id,livemode)
);
create table public.billing_founders (
  store_id uuid not null references public.stores(id),
  livemode boolean not null,
  reserved_until timestamptz not null,
  paid_at timestamptz,
  primary key(store_id,livemode)
);
create table public.billing_events (
  event_id text not null,
  livemode boolean not null,
  store_id uuid not null references public.stores(id),
  kind text not null,
  object_id text not null,
  created_at timestamptz not null default now(),
  primary key(event_id,livemode)
);
alter table public.billing_config enable row level security;
alter table public.workspace_billing enable row level security;
alter table public.billing_checkouts enable row level security;
alter table public.billing_founders enable row level security;
alter table public.billing_events enable row level security;
revoke all on public.billing_config,public.workspace_billing,public.billing_checkouts,public.billing_founders,public.billing_events from public,anon,authenticated,service_role;
grant select,update on public.billing_config to service_role;
grant select,insert,update on public.workspace_billing,public.billing_checkouts,public.billing_founders to service_role;
grant select,insert on public.billing_events to service_role;

create function public.reserve_billing_checkout(p_store_id uuid,p_owner_id uuid,p_livemode boolean,p_plan text,p_interval text)
returns setof public.billing_checkouts language plpgsql security invoker set search_path='' as $$
declare b public.workspace_billing; c public.billing_config; a public.billing_checkouts; f public.billing_founders; coupon text;
begin
  if not exists(select 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id) then raise insufficient_privilege; end if;
  if p_plan not in ('launch','grow') or p_interval not in ('month','year') then raise exception 'Invalid plan'; end if;
  select * into c from public.billing_config where livemode=p_livemode and enabled;
  if not found or coalesce(c.prices->>(p_plan||'_'||p_interval),'')='' then raise exception 'Billing is not configured'; end if;
  insert into public.workspace_billing(store_id,livemode) values(p_store_id,p_livemode) on conflict do nothing;
  select * into b from public.workspace_billing where store_id=p_store_id and livemode=p_livemode for update;
  if b.risk_hold or b.status in ('active','trialing','past_due','unpaid','incomplete','paused') then raise exception using errcode='PT409',message='Manage your existing subscription first.'; end if;
  select * into a from public.billing_checkouts where store_id=p_store_id and livemode=p_livemode;
  if found and a.state in ('pending','open') then
    -- An unknown creation must never be repeated beyond Stripe idempotency retention.
    if a.created_at < now()-interval '23 hours' and a.stripe_session_id is null then raise exception using errcode='PT409',message='Your unfinished checkout needs a support review.'; end if;
    if a.plan<>p_plan or a.interval<>p_interval then raise exception using errcode='PT409',message='Continue or cancel your existing subscription checkout first.'; end if;
    return next a; return;
  end if;
  if p_plan='launch' and p_interval='month' and c.founder_coupon is not null then
    perform pg_advisory_xact_lock(617502,case when p_livemode then 1 else 0 end);
    select * into f from public.billing_founders where store_id=p_store_id and livemode=p_livemode;
    if f.paid_at is null and (f.reserved_until>now() or (select count(*) from public.billing_founders where livemode=p_livemode and (paid_at is not null or reserved_until>now()))<50) then
      insert into public.billing_founders(store_id,livemode,reserved_until) values(p_store_id,p_livemode,now()+interval '16 days') on conflict(store_id,livemode) do update set reserved_until=excluded.reserved_until;
      coupon:=c.founder_coupon;
    end if;
  end if;
  insert into public.billing_checkouts(store_id,livemode,owner_id,plan,interval,price_id,coupon_id,trial_days)
    values(p_store_id,p_livemode,p_owner_id,p_plan,p_interval,c.prices->>(p_plan||'_'||p_interval),coupon,case when b.trial_used then 0 else 14 end)
    on conflict(store_id,livemode) do update set id=gen_random_uuid(),owner_id=excluded.owner_id,plan=excluded.plan,interval=excluded.interval,price_id=excluded.price_id,coupon_id=excluded.coupon_id,trial_days=excluded.trial_days,stripe_session_id=null,state='pending',created_at=now()
    returning * into a;
  return next a;
end $$;
revoke all on function public.reserve_billing_checkout(uuid,uuid,boolean,text,text) from public,anon,authenticated;
grant execute on function public.reserve_billing_checkout(uuid,uuid,boolean,text,text) to service_role;

create function public.sync_workspace_billing(p_store_id uuid,p_livemode boolean,p_subscription_id text,p_plan text,p_status text,p_interval text,p_trial_end timestamptz,p_paid_through timestamptz,p_cancel boolean,p_observed_at timestamptz)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  update public.workspace_billing set subscription_id=p_subscription_id,plan=p_plan,status=p_status,interval=p_interval,
    trial_used=trial_used or p_trial_end is not null,trial_end=p_trial_end,
    paid_through=coalesce(p_paid_through,paid_through),cancel_at_period_end=p_cancel,last_observed_at=p_observed_at
    where store_id=p_store_id and livemode=p_livemode and last_observed_at<=p_observed_at
    and (subscription_id is null or subscription_id=p_subscription_id or status in ('canceled','incomplete_expired','none'));
  return found;
end $$;
revoke all on function public.sync_workspace_billing(uuid,boolean,text,text,text,text,timestamptz,timestamptz,boolean,timestamptz) from public,anon,authenticated;
grant execute on function public.sync_workspace_billing(uuid,boolean,text,text,text,text,timestamptz,timestamptz,boolean,timestamptz) to service_role;

create function public.workspace_billing_usage(p_store_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'products',(select count(*) from public.products where store_id=p_store_id and deleted_at is null),
    'researchIdeas',(select count(*) from public.research_products where store_id=p_store_id),
    'storedBytes',(select coalesce(sum(case when o.metadata->>'size' ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end),0) from storage.objects o
      where o.name like p_store_id::text||'/%' or o.name in (select storage_path from public.products where store_id=p_store_id union select cover_path from public.products where store_id=p_store_id))
  )
$$;
revoke all on function public.workspace_billing_usage(uuid) from public,anon,authenticated;
grant execute on function public.workspace_billing_usage(uuid) to service_role;
