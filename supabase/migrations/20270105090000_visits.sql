-- Visits to sales (lib/visits.ts): how many visits a store had, and how many went on to look at a product, add it to
-- the bag or press Buy now, start a checkout and pay.
--
-- What is kept is the least that answers that. A visit is a random id made by the shopper's browser for one store,
-- with the day and the source it came from: no name, email, IP address, location or device. The ids, the products
-- each one reached and the link to its checkout are deleted within 7 days (lib/cleanup.ts). store_visit_days, which
-- only holds counts per day, is what the Analytics page reads and all that stays.
begin;

create table public.store_visits (
  id uuid primary key,
  store_id uuid not null references public.stores(id) on delete cascade,
  -- Null for the workspace's pages outside a storefront: single-product stores and its own shop.
  storefront_id uuid references public.storefronts(id) on delete cascade,
  source text not null check (source ~ '^[a-z_]{2,20}$'),
  -- The day the visit began (UTC). Everything it goes on to do counts towards that day.
  day date not null default (now() at time zone 'utc')::date,
  created_at timestamptz not null default now()
);
create index store_visits_created_idx on public.store_visits (created_at);
create index store_visits_store_idx on public.store_visits (store_id);
create index store_visits_storefront_idx on public.store_visits (storefront_id) where storefront_id is not null;

-- What a visit has reached, so each step counts once per visit. product_id '' is the visit as a whole.
-- Steps: 2 looked at a product, 3 bag or Buy now, 4 checkout, 5 paid.
create table public.store_visit_steps (
  visit_id uuid not null references public.store_visits(id) on delete cascade,
  product_id text not null,
  step smallint not null check (step between 2 and 5),
  primary key (visit_id, product_id, step)
);

create table public.store_visit_checkouts (
  checkout_id uuid primary key references public.checkouts(id) on delete cascade,
  visit_id uuid not null references public.store_visits(id) on delete cascade
);
create index store_visit_checkouts_visit_idx on public.store_visit_checkouts (visit_id);

create table public.store_visit_days (
  store_id uuid not null references public.stores(id) on delete cascade,
  -- The storefront, or the store's own id for its pages outside a storefront (a key can't hold a null).
  place uuid not null,
  day date not null,
  -- A sale source (lib/arrival.ts), or 'not_asked': arrivals of UK and EU visitors who haven't agreed to be counted,
  -- as a plain number with no id, source or product.
  source text not null check (source ~ '^[a-z_]{2,20}$'),
  product_id text not null default '',
  visits integer not null default 0,
  viewed integer not null default 0,
  added integer not null default 0,
  checkouts integer not null default 0,
  paid integer not null default 0,
  primary key (store_id, day, place, source, product_id)
);

alter table public.store_visits enable row level security;
alter table public.store_visit_steps enable row level security;
alter table public.store_visit_checkouts enable row level security;
alter table public.store_visit_days enable row level security;
revoke all on public.store_visits, public.store_visit_steps, public.store_visit_checkouts, public.store_visit_days from public, anon, authenticated;
grant select, insert, update, delete on public.store_visits, public.store_visit_steps, public.store_visit_checkouts, public.store_visit_days to service_role;

-- Marks a visit as having reached a step with these products, and every step before it: nobody buys something they
-- never saw, so a later step never shows more visits than an earlier one. Only what is new is added to the day.
create or replace function public.reach_visit_step(p_visit uuid, p_products text[], p_step integer) returns void
language sql security invoker set search_path = public as $$
  with visit as (
    select v.id, v.store_id, coalesce(v.storefront_id, v.store_id) as place, v.day, v.source from public.store_visits v
    where v.id = p_visit and cardinality(p_products) > 0
      -- Far more than anyone looks at in one visit: a script can't fill the table through one id.
      and (p_step > 3 or (select count(*) from public.store_visit_steps s where s.visit_id = v.id) < 400)
  ), added as (
    insert into public.store_visit_steps (visit_id, product_id, step)
    select visit.id, reached.product_id, step
    from visit, (select distinct unnest(p_products[1:40] || ''::text) as product_id) reached, generate_series(2, p_step) step
    order by reached.product_id, step
    on conflict do nothing
    returning product_id, step
  )
  insert into public.store_visit_days as d (store_id, place, day, source, product_id, viewed, added, checkouts, paid)
  select visit.store_id, visit.place, visit.day, visit.source, added.product_id,
    count(*) filter (where step = 2), count(*) filter (where step = 3), count(*) filter (where step = 4), count(*) filter (where step = 5)
  from added, visit group by 1, 2, 3, 4, 5 order by added.product_id
  on conflict (store_id, day, place, source, product_id) do update set
    viewed = d.viewed + excluded.viewed, added = d.added + excluded.added,
    checkouts = d.checkouts + excluded.checkouts, paid = d.paid + excluded.paid;
$$;

-- A visit, new or going on, with the products it looked at and added. False when the store isn't open or the id
-- belongs to another store. Products that aren't on sale in that store are ignored.
create or replace function public.record_visit(p_visit uuid, p_store uuid, p_storefront uuid, p_source text, p_viewed text[], p_added text[]) returns boolean
language plpgsql security invoker set search_path = public as $$
declare v_new uuid; v_viewed text[]; v_added text[];
begin
  if p_storefront is null then
    if not exists (select 1 from public.stores s where s.id = p_store) then return false; end if;
  elsif not exists (select 1 from public.storefronts f where f.id = p_storefront and f.store_id = p_store and f.deleted_at is null and f.site_published is not null) then
    return false;
  end if;

  insert into public.store_visits (id, store_id, storefront_id, source) values (p_visit, p_store, p_storefront, p_source)
    on conflict (id) do nothing returning id into v_new;
  if v_new is not null then
    insert into public.store_visit_days as d (store_id, place, day, source, visits)
      select v.store_id, coalesce(v.storefront_id, v.store_id), v.day, v.source, 1 from public.store_visits v where v.id = p_visit
      on conflict (store_id, day, place, source, product_id) do update set visits = d.visits + 1;
  elsif not exists (select 1 from public.store_visits v where v.id = p_visit and v.store_id = p_store and v.storefront_id is not distinct from p_storefront) then
    return false;
  end if;

  select coalesce(array_agg(p.id) filter (where p.id = any (p_viewed)), '{}'), coalesce(array_agg(p.id) filter (where p.id = any (p_added)), '{}')
    into v_viewed, v_added from public.products p
    where p.id = any (p_viewed || p_added) and p.store_id = p_store and p.storefront_id is not distinct from p_storefront
      and p.status = 'published' and p.deleted_at is null;
  perform public.reach_visit_step(p_visit, v_viewed, 2);
  perform public.reach_visit_step(p_visit, v_added, 3);
  return true;
end $$;

-- One arrival of a UK or EU visitor who hasn't agreed to be counted: a number, and nothing else.
create or replace function public.record_plain_arrival(p_store uuid, p_storefront uuid) returns boolean
language plpgsql security invoker set search_path = public as $$
begin
  if p_storefront is null then
    if not exists (select 1 from public.stores s where s.id = p_store) then return false; end if;
  elsif not exists (select 1 from public.storefronts f where f.id = p_storefront and f.store_id = p_store and f.deleted_at is null and f.site_published is not null) then
    return false;
  end if;
  insert into public.store_visit_days as d (store_id, place, day, source, visits)
    values (p_store, coalesce(p_storefront, p_store), (now() at time zone 'utc')::date, 'not_asked', 1)
    on conflict (store_id, day, place, source, product_id) do update set visits = d.visits + 1;
  return true;
end $$;

-- The products a checkout is for, in a bag or bought on their own.
create or replace function public.checkout_product_ids(p_checkout uuid) returns text[]
language sql stable security invoker set search_path = public as $$
  select coalesce(
    (select array_agg(distinct line ->> 'productId') from jsonb_array_elements(case when jsonb_typeof(c.cart_snapshot -> 'lines') = 'array' then c.cart_snapshot -> 'lines' else '[]'::jsonb end) line where line ->> 'productId' is not null),
    array[c.product_id])
  from public.checkouts c where c.id = p_checkout;
$$;

-- Joins a checkout to the visit it came from, starting one if the shopper's last was over.
create or replace function public.record_visit_checkout(p_checkout uuid, p_visit uuid, p_store uuid, p_storefront uuid, p_source text) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if not exists (select 1 from public.checkouts c where c.id = p_checkout and c.store_id = p_store) then return; end if;
  if not public.record_visit(p_visit, p_store, p_storefront, p_source, '{}', '{}') then return; end if;
  insert into public.store_visit_checkouts (checkout_id, visit_id) values (p_checkout, p_visit) on conflict do nothing;
  perform public.reach_visit_step(p_visit, public.checkout_product_ids(p_checkout), 4);
end $$;

-- However an order is made (card, free, gift card, recovered), its visit has paid. Counting never stops an order.
create or replace function public.record_visit_paid() returns trigger
language plpgsql security invoker set search_path = public as $$
declare v_checkout uuid; v_visit uuid;
begin
  begin
    select l.checkout_id, l.visit_id into v_checkout, v_visit from public.checkouts c join public.store_visit_checkouts l on l.checkout_id = c.id
      where c.stripe_session_id = new.stripe_session_id and c.store_id = new.store_id;
    if v_visit is not null then perform public.reach_visit_step(v_visit, public.checkout_product_ids(v_checkout), 5); end if;
  exception when others then raise warning 'Visit not marked as paid: %', sqlerrm;
  end;
  return null;
end $$;
create trigger orders_visit_paid after insert on public.orders for each row execute function public.record_visit_paid();

-- One period of visits to sales for the Analytics page: the path, and the same by source, store and product.
create or replace function public.visit_report(p_store uuid, p_from date, p_to date, p_place uuid, p_source text, p_product text) returns jsonb
language sql stable security invoker set search_path = public as $$
  with days as (
    select * from public.store_visit_days d where d.store_id = p_store and d.day between p_from and p_to and (p_place is null or d.place = p_place)
  ), counted as (
    select * from days where source <> 'not_asked' and (p_source is null or source = p_source)
  ), path as (
    -- The whole visit, or one product's share of it.
    select * from counted where product_id = coalesce(p_product, '')
  ), grouped as (
    select 'total' as part, '' as key, sum(visits) as visits, sum(viewed) as viewed, sum(added) as added, sum(checkouts) as checkouts, sum(paid) as paid from path
    union all select 'sources', source, sum(visits), sum(viewed), sum(added), sum(checkouts), sum(paid) from path group by source
    union all select 'places', place::text, sum(visits), sum(viewed), sum(added), sum(checkouts), sum(paid) from path group by place
    union all (select 'products', product_id, 0, sum(viewed), sum(added), sum(checkouts), sum(paid) from counted
      where product_id <> '' and (p_product is null or product_id = p_product) group by product_id order by sum(viewed) desc, product_id limit 20)
  ), lines as (
    select part, coalesce(viewed, 0) as rank, jsonb_build_object('key', key, 'visits', coalesce(visits, 0), 'viewed', coalesce(viewed, 0),
      'added', coalesce(added, 0), 'checkouts', coalesce(checkouts, 0), 'paid', coalesce(paid, 0)) as line, coalesce(visits, 0) as visits from grouped
  )
  select jsonb_build_object(
    'total', (select line - 'key' from lines where part = 'total'),
    'notAsked', case when p_source is null and p_product is null then coalesce((select sum(visits) from days where source = 'not_asked'), 0) else 0 end,
    'since', (select min(day) from public.store_visit_days where store_id = p_store),
    'sources', coalesce((select jsonb_agg(line order by visits desc, rank desc) from lines where part = 'sources'), '[]'),
    'places', coalesce((select jsonb_agg(line order by visits desc, rank desc) from lines where part = 'places'), '[]'),
    'products', coalesce((select jsonb_agg(line order by rank desc) from lines where part = 'products'), '[]'));
$$;

revoke all on function public.reach_visit_step(uuid, text[], integer), public.record_visit(uuid, uuid, uuid, text, text[], text[]),
  public.record_plain_arrival(uuid, uuid), public.checkout_product_ids(uuid), public.record_visit_checkout(uuid, uuid, uuid, uuid, text),
  public.record_visit_paid(), public.visit_report(uuid, date, date, uuid, text, text) from public, anon, authenticated;
grant execute on function public.reach_visit_step(uuid, text[], integer), public.record_visit(uuid, uuid, uuid, text, text[], text[]),
  public.record_plain_arrival(uuid, uuid), public.checkout_product_ids(uuid), public.record_visit_checkout(uuid, uuid, uuid, uuid, text),
  public.record_visit_paid(), public.visit_report(uuid, date, date, uuid, text, text) to service_role;

commit;
