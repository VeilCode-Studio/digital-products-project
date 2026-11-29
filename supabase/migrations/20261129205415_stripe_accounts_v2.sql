begin;
-- Keep historical payment references; new connections use Accounts v2.
alter table public.payment_connections add column integration text not null default 'oauth'
  check (integration in ('oauth','accounts_v2'));
alter table public.payment_connections alter column integration set default 'accounts_v2';
alter table public.payment_oauth_attempts add column flow text not null default 'oauth'
  check (flow in ('oauth','accounts_v2'));
alter table public.payment_oauth_attempts add column account_id text;

-- A durable idempotency key and frozen create parameters prevent duplicate Stripe accounts.
create table public.stripe_onboarding_accounts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  owner_user_id uuid not null,
  livemode boolean not null,
  country text not null check (country ~ '^[A-Z]{2}$'),
  display_name text not null check (length(display_name) between 1 and 80),
  contact_email text not null check (length(contact_email) between 3 and 254),
  account_id text unique,
  created_at timestamptz not null default now(),
  unique(store_id,livemode)
);
alter table public.stripe_onboarding_accounts enable row level security;
revoke all on public.stripe_onboarding_accounts from public,anon,authenticated;
grant all on public.stripe_onboarding_accounts to service_role;

create function public.reserve_stripe_onboarding_account(
  p_store_id uuid,p_owner_id uuid,p_livemode boolean,p_country text,p_name text,p_email text
) returns setof public.stripe_onboarding_accounts language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id for update;
  if not found then raise exception 'Store ownership required'; end if;
  insert into public.stripe_onboarding_accounts(store_id,owner_user_id,livemode,country,display_name,contact_email)
    values(p_store_id,p_owner_id,p_livemode,p_country,p_name,p_email)
    on conflict(store_id,livemode) do nothing;
  return query select * from public.stripe_onboarding_accounts
    where store_id=p_store_id and owner_user_id=p_owner_id and livemode=p_livemode;
end;
$$;
revoke all on function public.reserve_stripe_onboarding_account(uuid,uuid,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_stripe_onboarding_account(uuid,uuid,boolean,text,text,text) to service_role;

-- Serialize completing onboarding against disconnect. A stale/in-flight return
-- cannot undo an owner's disconnect, and concurrent returns activate only once.
create function public.activate_v2_payment_connection(
  p_store_id uuid,p_owner_id uuid,p_account_id text,p_livemode boolean,p_charges_enabled boolean,
  p_payouts_enabled boolean,p_country text,p_requirements text[],p_attempt_hash text
) returns uuid language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id for update;
  if not found then raise exception 'Store ownership required'; end if;
  update public.payment_oauth_attempts set consumed_at=now()
    where state_hash=p_attempt_hash and store_id=p_store_id and owner_user_id=p_owner_id and livemode=p_livemode
      and flow='accounts_v2' and account_id=p_account_id and consumed_at is null and expires_at>now();
  if not found then raise exception 'Onboarding return expired'; end if;
  return public.activate_payment_connection(p_store_id,p_owner_id,p_account_id,p_livemode,
    p_charges_enabled,p_payouts_enabled,p_country,p_requirements);
end;
$$;
revoke all on function public.activate_v2_payment_connection(uuid,uuid,text,boolean,boolean,boolean,text,text[],text) from public,anon,authenticated;
grant execute on function public.activate_v2_payment_connection(uuid,uuid,text,boolean,boolean,boolean,text,text[],text) to service_role;

-- Disconnect pauses this store without closing the merchant's financial account.
-- Invalidate unfinished returns atomically so an old link cannot reconnect it.
create function public.disconnect_stripe_connection(p_store_id uuid,p_owner_id uuid,p_livemode boolean)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
  perform 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id for update;
  if not found then raise exception 'Store ownership required'; end if;
  update public.payment_oauth_attempts set consumed_at=now()
    where store_id=p_store_id and owner_user_id=p_owner_id and livemode=p_livemode and consumed_at is null;
  update public.payment_connections set status='disconnected',charges_enabled=false,payouts_enabled=false,updated_at=now()
    where store_id=p_store_id and provider='stripe' and livemode=p_livemode and is_current;
  return true;
end;
$$;
revoke all on function public.disconnect_stripe_connection(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.disconnect_stripe_connection(uuid,uuid,boolean) to service_role;
commit;
