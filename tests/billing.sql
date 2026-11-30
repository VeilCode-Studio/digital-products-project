-- Staging only. Every fixture and configuration change is rolled back.
begin;
do $$
declare ids uuid[]:='{}'; owners uuid[]:='{}'; s uuid; u uuid; i integer; a public.billing_checkouts; again public.billing_checkouts; changed boolean;
begin
  if exists(select 1 from public.billing_founders where livemode) then raise exception 'Use a staging database without live-mode billing claims'; end if;
  if has_table_privilege('anon','public.workspace_billing','select') or has_table_privilege('authenticated','public.billing_config','update') then raise exception 'Client billing access is exposed'; end if;
  if has_function_privilege('authenticated','public.reserve_billing_checkout(uuid,uuid,boolean,text,text)','execute') then raise exception 'Client can reserve subscription checkout'; end if;
  if has_table_privilege('service_role','public.billing_events','update') or has_table_privilege('service_role','public.billing_events','delete') then raise exception 'Event journal is mutable'; end if;
  update public.billing_config set enabled=true,prices='{"launch_month":"price_sql_test"}',founder_coupon='coupon_sql_test' where livemode;
  for i in 1..51 loop
    s:=gen_random_uuid();u:=gen_random_uuid();ids:=array_append(ids,s);owners:=array_append(owners,u);
    insert into auth.users(id,email) values(u,u::text||'@billing-test.invalid');
    insert into public.stores(id,owner_user_id,name) values(s,u,'Billing rollback test');
    select * into a from public.reserve_billing_checkout(s,u,true,'launch','month');
    if (i<=50 and a.coupon_id is null) or (i=51 and a.coupon_id is not null) then raise exception 'Founding offer limit failed at %',i; end if;
    select * into again from public.reserve_billing_checkout(s,u,true,'launch','month');
    if a.id<>again.id then raise exception 'Checkout reservation is not idempotent'; end if;
  end loop;
  begin
    perform public.reserve_billing_checkout(ids[1],owners[2],true,'launch','month');
    raise exception 'Wrong owner was accepted';
  exception when insufficient_privilege then null; end;
  update public.billing_founders set reserved_until=now()-interval '1 minute' where store_id=ids[1] and livemode;
  update public.billing_founders set paid_at=now(),reserved_until=now()-interval '1 minute' where store_id=ids[2] and livemode;
  update public.billing_checkouts set state='expired' where store_id=ids[51] and livemode;
  select * into a from public.reserve_billing_checkout(ids[51],owners[51],true,'launch','month');
  if a.coupon_id is null then raise exception 'Unpaid founding place was not released'; end if;
  select public.sync_workspace_billing(ids[1],true,'sub_sql_test','launch','trialing','month',now()+interval '14 days',null,false,now()+interval '1 minute') into changed;
  if not changed then raise exception 'Trial snapshot was not saved'; end if;
  select public.sync_workspace_billing(ids[1],true,'sub_sql_test','launch','canceled','month',null,null,false,now()) into changed;
  if changed then raise exception 'Stale observation overwrote current subscription'; end if;
  select public.sync_workspace_billing(ids[1],true,'sub_sql_test','launch','canceled','month',null,null,false,now()+interval '2 minutes') into changed;
  if not (select trial_used from public.workspace_billing where store_id=ids[1] and livemode) then raise exception 'Cancellation erased trial history'; end if;
end $$;
rollback;
