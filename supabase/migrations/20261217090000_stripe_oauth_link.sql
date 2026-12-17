begin;
-- Additive: lets a seller link a Stripe account they already own (Connect OAuth).
-- 'oauth' stays reserved for the retired first-generation connections; accounts_v2 is untouched.
alter table public.payment_connections drop constraint if exists payment_connections_integration_check;
alter table public.payment_connections add constraint payment_connections_integration_check
  check (integration in ('oauth','accounts_v2','oauth_link'));

-- Consumes the one-time authorization attempt and activates the link in one transaction,
-- so a replayed return or a concurrent disconnect cannot reconnect the store.
create function public.activate_oauth_link_connection(
  p_store_id uuid,p_owner_id uuid,p_account_id text,p_livemode boolean,p_charges_enabled boolean,
  p_payouts_enabled boolean,p_country text,p_requirements text[],p_attempt_hash text
) returns uuid language plpgsql security invoker set search_path='' as $$
declare connection_id uuid;
begin
  perform 1 from public.stores where id=p_store_id and owner_user_id=p_owner_id for update;
  if not found then raise exception 'Store ownership required'; end if;
  update public.payment_oauth_attempts set consumed_at=now()
    where state_hash=p_attempt_hash and store_id=p_store_id and owner_user_id=p_owner_id and livemode=p_livemode
      and flow='oauth' and consumed_at is null and expires_at>now();
  if not found then raise exception 'Authorization return expired'; end if;
  connection_id := public.activate_payment_connection(p_store_id,p_owner_id,p_account_id,p_livemode,
    p_charges_enabled,p_payouts_enabled,p_country,p_requirements);
  update public.payment_connections set integration='oauth_link' where id=connection_id;
  return connection_id;
end;
$$;
revoke all on function public.activate_oauth_link_connection(uuid,uuid,text,boolean,boolean,boolean,text,text[],text) from public,anon,authenticated;
grant execute on function public.activate_oauth_link_connection(uuid,uuid,text,boolean,boolean,boolean,text,text[],text) to service_role;
commit;
