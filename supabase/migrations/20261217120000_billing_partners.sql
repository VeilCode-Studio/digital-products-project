-- Accounts the platform owner has granted the $0.50/month Partner price (Grow plan).
create table public.billing_partners (
  email text primary key check (email = lower(email) and length(email) between 3 and 254),
  note text not null default '' check (length(note) <= 200),
  created_at timestamptz not null default now()
);
alter table public.billing_partners enable row level security;
revoke all on public.billing_partners from public, anon, authenticated;
grant select, insert, update, delete on public.billing_partners to service_role;
