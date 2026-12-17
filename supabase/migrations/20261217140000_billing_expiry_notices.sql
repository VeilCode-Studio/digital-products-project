-- One row per expiry email sent, so the daily job never repeats one for the same period.
create table public.billing_expiry_notices (
  store_id uuid not null references public.stores(id) on delete cascade,
  livemode boolean not null,
  kind text not null check (kind in ('soon','final','expired')),
  period_end timestamptz not null,
  sent_at timestamptz not null default now(),
  primary key (store_id, livemode, kind, period_end)
);
alter table public.billing_expiry_notices enable row level security;
revoke all on public.billing_expiry_notices from public, anon, authenticated;
grant select, insert, delete on public.billing_expiry_notices to service_role;
