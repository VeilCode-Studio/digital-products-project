-- Domain purchases hold the card first and charge it once the registrar has registered the domain
-- (lib/domain-purchase-fulfillment.ts), and keep what went wrong and how the money went back.
begin;

alter table public.domain_purchases
  -- 'manual': the card is held, then charged. Purchases from before this were charged at checkout.
  add column capture_method text not null default 'automatic' check (capture_method in ('automatic','manual')),
  add column payment_captured_at timestamptz,
  add column submitted_at timestamptz,
  -- The registrar's own words, without contact details or keys. The code is in failure_code.
  add column failure_message text check (length(failure_message) <= 300),
  -- A charge or refund that didn't go through, kept apart so it never replaces why the registration failed.
  add column payment_error text check (length(payment_error) <= 100),
  -- released: the hold ended, nothing was charged. reversed: the charge disappears. refunded: a credit arrives.
  add column refund_kind text check (refund_kind in ('released','reversed','refunded')),
  add column refund_reference text check (length(refund_reference) <= 100),
  add column returned_at timestamptz,
  add column failure_emailed_at timestamptz;

-- A released hold has no refund, and an order the registrar never answered has no order number even when the domain is ours.
alter table public.domain_purchases
  drop constraint domain_purchase_refund_record,
  drop constraint domain_purchase_order_record,
  add constraint domain_purchase_refund_record check (status <> 'refunded' or stripe_refund_id is not null or refund_kind is not distinct from 'released'),
  add constraint domain_purchase_order_record check (
    status not in ('registration_pending','registered') or registrar_order_id is not null or (status = 'registered' and submitted_at is not null)
  );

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
        new.amount, new.renewal_amount, new.currency, new.years, new.auto_renew, new.request_hash, new.created_at, new.capture_method)
      is distinct from
       (old.id, old.store_id, old.owner_user_id, old.product_id, old.storefront_id, old.hostname, old.origin, old.livemode,
        old.amount, old.renewal_amount, old.currency, old.years, old.auto_renew, old.request_hash, old.created_at, old.capture_method) then
      raise exception 'Reviewed domain purchase cannot be changed' using errcode = '23514';
    end if;
    if old.stripe_session_id is not null and new.stripe_session_id is distinct from old.stripe_session_id
      or old.stripe_payment_intent_id is not null and new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id
      or old.registrar_order_id is not null and new.registrar_order_id is distinct from old.registrar_order_id
      or old.stripe_refund_id is not null and new.stripe_refund_id is distinct from old.stripe_refund_id
      or old.payment_captured_at is not null and new.payment_captured_at is distinct from old.payment_captured_at then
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
  if new.status = 'registering' and new.submitted_at is null then new.submitted_at := now(); end if;
  if new.status = 'refunded' and new.returned_at is null then new.returned_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;


create index domain_purchases_history on public.domain_purchases(store_id, created_at desc);

-- Test purchases from before this have nobody waiting for an email. When the money went back is only known by the last change.
alter table public.domain_purchases disable trigger user;
update public.domain_purchases set failure_emailed_at = now() where not livemode and status = 'refunded';
update public.domain_purchases set returned_at = updated_at where status = 'refunded';
alter table public.domain_purchases enable trigger user;

commit;
