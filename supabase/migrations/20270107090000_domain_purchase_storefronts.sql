-- A domain can be bought for a whole storefront, not only for one product's own page
-- (lib/domain-purchase-journal.ts). Every purchase is for exactly one of the two.
begin;

alter table public.domain_purchases alter column product_id drop not null;
alter table public.domain_purchases add column storefront_id uuid;
alter table public.domain_purchases add constraint domain_purchase_storefront
  foreign key (store_id, storefront_id) references public.storefronts(store_id, id);
alter table public.domain_purchases add constraint domain_purchase_one_target
  check (num_nonnulls(product_id, storefront_id) = 1);

-- What was reviewed can't change afterwards, the storefront included.
create or replace function public.guard_domain_purchase() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status <> 'checkout_pending' or new.contact is null or new.stripe_session_id is not null
      or new.stripe_payment_intent_id is not null or new.registrar_order_id is not null or new.stripe_refund_id is not null then
      raise exception 'Domain purchase must start with a reviewed unpaid request' using errcode = '23514';
    end if;
    if not exists (select 1 from public.stores s where s.id = new.store_id and s.owner_user_id = new.owner_user_id) then
      raise exception 'Domain purchase owner does not own the store' using errcode = '42501';
    end if;
  else
    if (new.id, new.store_id, new.owner_user_id, new.product_id, new.storefront_id, new.hostname, new.origin, new.livemode,
        new.amount, new.renewal_amount, new.currency, new.years, new.auto_renew, new.request_hash, new.created_at)
      is distinct from
       (old.id, old.store_id, old.owner_user_id, old.product_id, old.storefront_id, old.hostname, old.origin, old.livemode,
        old.amount, old.renewal_amount, old.currency, old.years, old.auto_renew, old.request_hash, old.created_at) then
      raise exception 'Reviewed domain purchase cannot be changed' using errcode = '23514';
    end if;
    if old.stripe_session_id is not null and new.stripe_session_id is distinct from old.stripe_session_id
      or old.stripe_payment_intent_id is not null and new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id
      or old.registrar_order_id is not null and new.registrar_order_id is distinct from old.registrar_order_id
      or old.stripe_refund_id is not null and new.stripe_refund_id is distinct from old.stripe_refund_id then
      raise exception 'Domain purchase provider references cannot be changed' using errcode = '23514';
    end if;
    if old.status <> new.status and not (
      old.status = 'checkout_pending' and new.status in ('paid','expired') or
      old.status = 'paid' and new.status = 'registering' or
      old.status = 'registering' and new.status in ('registration_pending','registered','registration_failed','registration_unknown') or
      old.status = 'registration_pending' and new.status in ('registered','registration_failed','registration_unknown') or
      old.status = 'registration_unknown' and new.status in ('registration_pending','registered','registration_failed') or
      old.status = 'registration_failed' and new.status = 'refund_pending' or
      old.status = 'refund_pending' and new.status in ('refunded','refund_failed') or
      old.status = 'refund_failed' and new.status = 'refund_pending'
    ) then
      raise exception 'Invalid domain purchase transition' using errcode = '23514';
    end if;
    if new.contact is distinct from old.contact and new.contact is not null then
      raise exception 'Registrant details cannot be replaced after purchase review' using errcode = '23514';
    end if;
  end if;
  if new.status in ('registered','refunded','expired') then new.contact := null; end if;
  if new.status = 'registered' and new.registered_at is null then new.registered_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;

commit;
