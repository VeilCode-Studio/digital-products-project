-- The Customers page: suspension, a record of what the platform owner did, per-workspace totals,
-- and one all-or-nothing deletion of a workspace.

begin;

alter table public.stores
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_reason text check (char_length(suspended_reason) <= 300);

create table public.platform_customer_audit (
  id bigint generated always as identity primary key,
  -- No foreign key: the record of a deletion outlives the account.
  customer_id uuid not null,
  action text not null check (action in ('suspended', 'restored', 'trial_extended', 'password_reset', 'verification_resent', 'partner_on', 'partner_off', 'note', 'exported', 'deleted')),
  detail text not null default '' check (char_length(detail) <= 1000),
  actor uuid not null,
  created_at timestamptz not null default now()
);
create index platform_customer_audit_customer on public.platform_customer_audit (customer_id, created_at desc);
alter table public.platform_customer_audit enable row level security;
revoke all on public.platform_customer_audit from anon, authenticated;
grant select, insert, delete on public.platform_customer_audit to service_role;

create or replace function public.platform_customer_stats()
returns table (store_id uuid, products bigint, published bigint, orders bigint, revenue jsonb, last_order timestamptz, storefronts bigint, domains bigint, subscribers bigint)
language sql stable security definer set search_path = '' as $$
  select s.id,
    (select count(*) from public.products p where p.store_id = s.id),
    (select count(*) from public.products p where p.store_id = s.id and p.status = 'published'),
    (select count(*) from public.orders o where o.store_id = s.id),
    coalesce((select jsonb_object_agg(t.currency, t.total) from (
      select o.currency, sum(o.amount_total - coalesce(o.refunded_amount, 0)) as total
      from public.orders o where o.store_id = s.id group by o.currency) t), '{}'::jsonb),
    (select max(o.created_at) from public.orders o where o.store_id = s.id),
    (select count(*) from public.storefronts f where f.store_id = s.id and f.deleted_at is null),
    (select count(*) from public.store_domains d where d.store_id = s.id),
    (select count(*) from public.subscribers b where b.store_id = s.id)
  from public.stores s
$$;
revoke all on function public.platform_customer_stats() from public, anon, authenticated;
grant execute on function public.platform_customer_stats() to service_role;

-- Removes every record belonging to one person, children first. A function body is one transaction,
-- so a failure anywhere leaves everything as it was. The sign-in account itself is removed by the app.
create or replace function public.delete_workspace(p_user_id uuid, p_protected_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ids uuid[];
begin
  if p_user_id is null or p_protected_user is null or p_user_id = p_protected_user then
    raise exception 'This account cannot be deleted' using errcode = '42501';
  end if;
  select coalesce(array_agg(id), '{}') into ids from public.stores where owner_user_id = p_user_id;

  delete from public.cart_downloads where store_id = any(ids);
  delete from public.checkouts where store_id = any(ids);
  delete from public.product_payment_refs where store_id = any(ids);
  delete from public.reviews where store_id = any(ids);
  delete from public.pinterest_events where store_id = any(ids);
  delete from public.pinterest_pins where store_id = any(ids);
  delete from public.pinterest_storefronts where store_id = any(ids);
  delete from public.orders where store_id = any(ids);
  delete from public.store_domains where store_id = any(ids);
  delete from public.domain_purchases where store_id = any(ids) or owner_user_id = p_user_id;
  delete from public.storefront_preview_links where store_id = any(ids);
  delete from public.email_campaigns where store_id = any(ids);
  delete from public.subscribers where store_id = any(ids);
  delete from public.affiliates where store_id = any(ids);
  delete from public.gift_cards where store_id = any(ids);
  delete from public.short_links where store_id = any(ids);
  delete from public.billing_checkouts where store_id = any(ids);
  delete from public.billing_events where store_id = any(ids);
  delete from public.billing_founders where store_id = any(ids);
  delete from public.workspace_billing where store_id = any(ids);
  delete from public.stripe_onboarding_accounts where store_id = any(ids);
  delete from public.payment_oauth_attempts where store_id = any(ids) or owner_user_id = p_user_id;
  delete from public.products where store_id = any(ids);
  delete from public.shipping_profiles where store_id = any(ids);
  delete from public.storefronts where store_id = any(ids);
  delete from public.payment_connections where store_id = any(ids);
  delete from public.stores where id = any(ids);
  delete from public.platform_customer_audit where customer_id = p_user_id and action = 'note';
end $$;
revoke all on function public.delete_workspace(uuid, uuid) from public, anon, authenticated;
grant execute on function public.delete_workspace(uuid, uuid) to service_role;

commit;
