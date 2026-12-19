-- Platform-wide choices made in Platform controls (first: the public landing page theme), one row per
-- environment and key, so a development server sharing the preview database never changes staging.
create table public.platform_settings (
  environment text not null check (environment in ('production','preview','development')),
  key text not null check (key ~ '^[a-z_]{2,40}$'),
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  primary key (environment, key)
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;
grant select, insert, update on public.platform_settings to service_role;
