-- Health of platform-wide integrations (CJ today), so a disabled key or revoked access raises an
-- alert in Platform controls, a banner for the platform owner, and one email a day while it lasts.
create table public.integration_alerts (
  provider text primary key,
  status text not null check (status in ('ok','failing')),
  message text not null default '',
  failing_since timestamptz,
  last_failure_at timestamptz,
  last_ok_at timestamptz,
  alerted_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.integration_alerts enable row level security;
revoke all on public.integration_alerts from public, anon, authenticated;
grant select, insert, update, delete on public.integration_alerts to service_role;
