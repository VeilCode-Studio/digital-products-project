-- The Back-in-stock alerts app (lib/apps.ts, lib/stock-alerts.ts): shoppers leave an email on a sold-out
-- option and get one email when it has stock again. notified_at is claimed before sending, so each
-- request is emailed at most once.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts'));

create table public.stock_alerts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id text not null,
  variant_id uuid not null references public.product_variants(id) on delete cascade,
  email text not null check (char_length(email) between 3 and 254),
  created_at timestamptz not null default now(),
  notified_at timestamptz,
  unique (variant_id, email)
);
create index stock_alerts_waiting on public.stock_alerts (store_id, product_id) where notified_at is null;

alter table public.stock_alerts enable row level security;
revoke all on public.stock_alerts from public, anon, authenticated;

commit;
