-- PodStore Apps (lib/apps.ts): optional features each workspace installs. A row means installed.
begin;

create table public.workspace_apps (
  store_id uuid not null references public.stores(id) on delete cascade,
  app_key text not null check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump')),
  installed_at timestamptz not null default now(),
  installed_by uuid,
  primary key (store_id, app_key)
);

alter table public.workspace_apps enable row level security;
revoke all on public.workspace_apps from public, anon, authenticated;

-- Workspaces already using these features keep them: install each app where it's in use.
insert into public.workspace_apps (store_id, app_key)
select distinct store_id, 'affiliates' from public.affiliates
union
select distinct store_id, 'gift_cards' from public.gift_cards
union
select distinct store_id, 'gift_cards' from public.storefronts
  where deleted_at is null and (site_draft #>> '{giftCards,enabled}' = 'true' or site_published #>> '{giftCards,enabled}' = 'true')
union
select distinct store_id, 'countdown' from public.storefronts
  where deleted_at is null and (jsonb_typeof(site_draft -> 'countdown') = 'object' or jsonb_typeof(site_published -> 'countdown') = 'object')
union
select distinct store_id, 'countdown' from public.products
  where page is not null and jsonb_path_exists(page, '$.**.endsAt ? (@.type() == "string")')
union
select distinct store_id, 'order_bump' from public.storefronts
  where deleted_at is null and (jsonb_typeof(site_draft -> 'bagOffer') = 'object' or jsonb_typeof(site_published -> 'bagOffer') = 'object')
on conflict do nothing;

commit;
