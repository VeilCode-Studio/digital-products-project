-- Pop-up campaigns (lib/popups.ts), an installable app: a designed pop-up, slide-in or bar shown to
-- storefront visitors for a set period (Black Friday, Christmas, a sign-up offer). Content and display
-- rules are JSON checked in the app; dates, status and brands are columns so live campaigns are cheap to find.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts', 'popups'));

create table public.popup_campaigns (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (length(name) between 1 and 80),
  template text not null default 'custom' check (length(template) between 1 and 40),
  -- draft: being written; live: on (shown between starts_at and ends_at); paused: switched off.
  status text not null default 'draft' check (status in ('draft', 'live', 'paused')),
  -- Storefronts it shows on; empty means every storefront in the workspace.
  storefront_ids uuid[] not null default '{}',
  starts_at timestamptz,
  ends_at timestamptz,
  priority integer not null default 0 check (priority between 0 and 100),
  content jsonb not null default '{}'::jsonb,
  rules jsonb not null default '{}'::jsonb,
  -- The discount code it hands out (upper case, as in discount_codes), for crediting orders to it.
  discount_code text check (discount_code is null or length(discount_code) between 3 and 24),
  views integer not null default 0 check (views >= 0),
  clicks integer not null default 0 check (clicks >= 0),
  signups integer not null default 0 check (signups >= 0),
  created_by text not null default 'owner' check (created_by in ('owner', 'assistant')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index popup_campaigns_store_idx on public.popup_campaigns (store_id, updated_at desc);
create index popup_campaigns_live_idx on public.popup_campaigns (store_id) where status = 'live';

alter table public.popup_campaigns enable row level security;
revoke all on public.popup_campaigns from public, anon, authenticated;
grant select, insert, update, delete on public.popup_campaigns to service_role;

-- Counts a view, click or sign-up in one statement, so busy storefronts never lose counts to races.
create or replace function public.popup_campaign_count(p_id uuid, p_store uuid, p_kind text)
returns void language sql security invoker set search_path = public as $$
  update public.popup_campaigns set
    views = views + (p_kind = 'view')::int,
    clicks = clicks + (p_kind = 'click')::int,
    signups = signups + (p_kind = 'signup')::int
  where id = p_id and store_id = p_store and status = 'live';
$$;
revoke all on function public.popup_campaign_count(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.popup_campaign_count(uuid, uuid, text) to service_role;

commit;
