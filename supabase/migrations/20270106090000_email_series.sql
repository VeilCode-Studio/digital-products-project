-- Email follow-up (lib/email-automations.ts): three more series beside the welcome one (an unfinished checkout, after
-- a purchase, winning someone back), one marketing email a day per person per shop, and what each series brought in.
-- Adds columns and functions and widens three checks; nothing already saved changes and nothing is switched on.
-- The app that is live today keeps working on it. Apply to the PREVIEW project first, verify, then production.
begin;

alter table public.email_automations drop constraint email_automations_trigger_check;
alter table public.email_automations add constraint email_automations_trigger_check
  check (trigger in ('signup', 'checkout', 'purchase', 'win_back'));
alter table public.email_automations
  -- When it was last switched on: orders placed before that don't start a series.
  add column enabled_at timestamptz,
  -- Win back only: this many days without an order.
  add column quiet_days integer check (quiet_days is null or quiet_days between 14 and 730);
update public.email_automations set enabled_at = updated_at where enabled;

-- A person can meet a series again for another bag, order or quiet spell; "once" is the welcome series.
alter table public.email_enrolments add column occurrence text not null default 'once' check (length(occurrence) between 1 and 80);
alter table public.email_enrolments drop constraint email_enrolments_automation_id_subscriber_id_key;
alter table public.email_enrolments add constraint email_enrolments_occurrence_key unique (automation_id, subscriber_id, occurrence);
alter table public.email_enrolments drop constraint email_enrolments_stop_reason_check;
alter table public.email_enrolments add constraint email_enrolments_stop_reason_check
  check (stop_reason in ('unsubscribed', 'purchased', 'bounced', 'complained', 'cancelled', 'reminder'));

alter table public.email_sends
  add column enrolment_id uuid references public.email_enrolments(id) on delete cascade,
  -- The shop it was from: its storefront, or the workspace for products outside one.
  add column shop_id uuid,
  add column clicked_at timestamptz,
  add column unsubscribed_at timestamptz;
update public.email_sends s set shop_id = coalesce(e.storefront_id, s.store_id) from public.email_senders e where e.id = s.sender_id;
alter table public.email_sends drop constraint email_sends_step_id_subscriber_id_key;
create unique index email_sends_step_once on public.email_sends (step_id, subscriber_id) where enrolment_id is null;
create unique index email_sends_step_enrolment on public.email_sends (step_id, enrolment_id) where enrolment_id is not null;
create index email_sends_person on public.email_sends (subscriber_id, created_at);

-- Ticked beside the bag's email box: they also agreed to hear about new products and offers.
alter table public.checkouts add column marketing_asked_at timestamptz;
alter table public.subscribers drop constraint subscribers_source_check;
alter table public.subscribers add constraint subscribers_source_check
  check (source in ('free-download', 'manual', 'newsletter', 'popup', 'bag'));
create index orders_store_email on public.orders (store_id, lower(trim(email)), created_at);

-- When someone agreed to one shop's emails; null when they haven't, have unsubscribed, or can't be written to.
create function public.email_agreed_since(p_subscriber_id uuid, p_storefront_id uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  select case when s.storefront_id is not distinct from p_storefront_id then coalesce(s.consented_at, s.created_at)
    else (select j.confirmed_at from public.subscriber_storefronts j where j.subscriber_id = s.id and j.storefront_id = p_storefront_id) end
  from public.subscribers s
  where s.id = p_subscriber_id and s.marketing_consent and s.unsubscribed_at is null
    and not exists (select 1 from public.email_suppressions x where x.store_id = s.store_id and x.email = lower(s.email));
$$;

-- The storefront an order was placed on; null for a product outside any storefront.
create function public.order_storefront(p_store_id uuid, p_product_id text, p_cart jsonb)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce((p_cart->>'storefrontId')::uuid, (select p.storefront_id from public.products p where p.store_id = p_store_id and p.id = p_product_id));
$$;

-- The last check before a marketing email leaves, campaigns and series alike. Holding the person's row means two
-- senders can't both pass, and an unsubscribe that has just been pressed is always seen. "ok" has written it down.
create function public.claim_marketing_email(
  p_id uuid, p_store_id uuid, p_storefront_id uuid, p_subscriber_id uuid, p_sender_id uuid, p_automation_id uuid, p_step_id uuid,
  p_enrolment_id uuid, p_campaign_id uuid, p_file_product_id text, p_file_token_hash text, p_file_expires_at timestamptz)
returns table (result text, again_at timestamptz) language plpgsql security definer set search_path = '' as $$
declare
  person public.subscribers;
  shop uuid := coalesce(p_storefront_id, p_store_id);
  latest timestamptz;
begin
  select * into person from public.subscribers s where s.id = p_subscriber_id and s.store_id = p_store_id for update;
  if not found or not person.marketing_consent or person.unsubscribed_at is not null
    or exists (select 1 from public.email_suppressions x where x.store_id = p_store_id and x.email = lower(person.email))
    or (p_step_id is not null and public.email_agreed_since(p_subscriber_id, p_storefront_id) is null) then
    return query select 'unsubscribed'::text, null::timestamptz; return;
  end if;
  if p_automation_id is not null and not exists (select 1 from public.email_automations a where a.id = p_automation_id and a.store_id = p_store_id and a.enabled) then
    return query select 'off'::text, null::timestamptz; return;
  end if;
  if exists (select 1 from public.email_sends e where e.subscriber_id = p_subscriber_id
    and ((p_campaign_id is not null and e.campaign_id = p_campaign_id)
      or (p_step_id is not null and e.step_id = p_step_id and e.enrolment_id is not distinct from p_enrolment_id))) then
    return query select 'duplicate'::text, null::timestamptz; return;
  end if;
  select max(e.created_at) into latest from public.email_sends e
    where e.subscriber_id = p_subscriber_id and e.shop_id = shop and e.status <> 'failed' and e.created_at > now() - interval '24 hours';
  if latest is not null then
    return query select 'today'::text, latest + interval '24 hours'; return;
  end if;
  insert into public.email_sends (id, store_id, shop_id, sender_id, subscriber_id, automation_id, step_id, enrolment_id, campaign_id, status, file_product_id, file_token_hash, file_expires_at)
    values (p_id, p_store_id, shop, p_sender_id, p_subscriber_id, p_automation_id, p_step_id, p_enrolment_id, p_campaign_id, 'sending', p_file_product_id, p_file_token_hash, p_file_expires_at);
  return query select 'ok'::text, null::timestamptz;
end $$;

-- Everyone a win-back series would write to now: agreed to this shop's emails, no order from it for the set time
-- (counted from agreeing when they never ordered), not already written to about this quiet spell, and not partway
-- through another of the shop's series.
create function public.win_back_people(p_store_id uuid, p_storefront_id uuid, p_automation_id uuid, p_days integer)
returns table (subscriber_id uuid, occurrence text) language sql stable security definer set search_path = '' as $$
  select s.id, coalesce(last.id::text, 'signup')
  from public.subscribers s
  cross join lateral (select public.email_agreed_since(s.id, p_storefront_id) as since) agreed
  left join lateral (
    select o.id, o.created_at from public.orders o
    where o.store_id = p_store_id and lower(trim(o.email)) = s.email and public.order_storefront(o.store_id, o.product_id, o.cart_snapshot) is not distinct from p_storefront_id
    order by o.created_at desc limit 1
  ) last on true
  where s.store_id = p_store_id and s.marketing_consent and s.unsubscribed_at is null and agreed.since is not null
    and greatest(agreed.since, last.created_at) < now() - make_interval(days => p_days)
    and not exists (select 1 from public.email_enrolments e where e.automation_id = p_automation_id and e.subscriber_id = s.id
      and (e.status = 'active' or e.occurrence = coalesce(last.id::text, 'signup')))
    and not exists (select 1 from public.email_enrolments e join public.email_automations a on a.id = e.automation_id
      where e.subscriber_id = s.id and e.status = 'active' and a.enabled and a.store_id = p_store_id and a.storefront_id is not distinct from p_storefront_id);
$$;

-- Starts the after-purchase and win-back series for whoever has become due. Reads what orders already say, so
-- nothing is added to checkout. A shipped order starts once it has arrived: delivered, or 12 days after shipping.
create function public.start_email_series(p_limit integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare started integer := 0; n integer; a record;
begin
  for a in
    select x.* from public.email_automations x
    join public.email_senders s on s.store_id = x.store_id and s.storefront_id is not distinct from x.storefront_id and s.status = 'verified'
    join public.workspace_apps w on w.store_id = x.store_id and w.app_key = 'email_automations'
    where x.enabled and x.trigger in ('purchase', 'win_back')
  loop
    if a.trigger = 'purchase' then
      insert into public.email_enrolments (store_id, automation_id, subscriber_id, occurrence)
        select distinct on (s.id) a.store_id, a.id, s.id, o.id::text
        from public.orders o join public.subscribers s on s.store_id = o.store_id and s.email = lower(trim(o.email))
        where o.store_id = a.store_id and o.created_at >= a.enabled_at and o.created_at > now() - interval '90 days'
          and o.cancelled_at is null and coalesce(o.refunded_amount, 0) = 0
          and (case when coalesce(o.kind, 'digital') = 'digital' then o.created_at > now() - interval '7 days'
            when o.delivered_at is not null then o.delivered_at > now() - interval '14 days'
            else o.shipped_at between now() - interval '26 days' and now() - interval '12 days' end)
          and public.order_storefront(o.store_id, o.product_id, o.cart_snapshot) is not distinct from a.storefront_id
          and public.email_agreed_since(s.id, a.storefront_id) is not null
          -- Someone who orders often is thanked once a month, not every time.
          and not exists (select 1 from public.email_enrolments e where e.automation_id = a.id and e.subscriber_id = s.id
            and (e.status = 'active' or e.created_at > now() - interval '30 days' or e.occurrence = o.id::text))
        order by s.id, o.created_at desc
        limit p_limit
      on conflict do nothing;
    else
      insert into public.email_enrolments (store_id, automation_id, subscriber_id, occurrence)
        select a.store_id, a.id, w.subscriber_id, w.occurrence
        from public.win_back_people(a.store_id, a.storefront_id, a.id, coalesce(a.quiet_days, 60)) w limit p_limit
      on conflict do nothing;
    end if;
    get diagnostics n = row_count;
    started := started + n;
  end loop;
  return started;
end $$;

-- What each email of each series did. An order counts for the last series email its buyer clicked in the 7 days before.
create function public.email_series_results(p_store_id uuid)
returns table (automation_id uuid, step_id uuid, sent bigint, clicked bigint, unsubscribed bigint, orders bigint, revenue jsonb)
language sql stable security definer set search_path = '' as $$
  with sends as (
    select e.* from public.email_sends e where e.store_id = p_store_id and e.automation_id is not null and e.status <> 'failed'
  ), credited as (
    select distinct on (o.id) o.id, lower(coalesce(o.currency, 'usd')) as currency,
      greatest(0, coalesce(o.amount_total, 0) - coalesce(o.refunded_amount, 0)) as amount, e.automation_id, e.step_id
    from sends e join public.subscribers s on s.id = e.subscriber_id
    join public.orders o on o.store_id = p_store_id and lower(trim(o.email)) = s.email
      and o.created_at >= e.clicked_at and o.created_at < e.clicked_at + interval '7 days'
    where o.cancelled_at is null and coalesce(public.order_storefront(o.store_id, o.product_id, o.cart_snapshot), o.store_id) = e.shop_id
    order by o.id, e.clicked_at desc
  ), money as (
    select c.automation_id, c.step_id, sum(c.n)::bigint as orders, jsonb_object_agg(c.currency, c.amount) as revenue
    from (select automation_id, step_id, currency, count(*) as n, sum(amount) as amount from credited group by 1, 2, 3) c group by 1, 2
  )
  select e.automation_id, e.step_id, count(*), count(e.clicked_at), count(e.unsubscribed_at), coalesce(max(m.orders), 0), coalesce((array_agg(m.revenue))[1], '{}'::jsonb)
  from sends e left join money m on m.automation_id = e.automation_id and m.step_id = e.step_id
  group by e.automation_id, e.step_id;
$$;

revoke all on function public.email_agreed_since(uuid, uuid), public.order_storefront(uuid, text, jsonb),
  public.claim_marketing_email(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, timestamptz),
  public.win_back_people(uuid, uuid, uuid, integer), public.start_email_series(integer), public.email_series_results(uuid) from public, anon, authenticated;
grant execute on function public.email_agreed_since(uuid, uuid), public.order_storefront(uuid, text, jsonb),
  public.claim_marketing_email(uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, timestamptz),
  public.win_back_people(uuid, uuid, uuid, integer), public.start_email_series(integer), public.email_series_results(uuid) to service_role;

commit;
