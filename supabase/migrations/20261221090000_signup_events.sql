-- The signup funnel: form opened, form sent, email verified or Google sign-up, reached the dashboard.
begin;

create table public.signup_events (
  id bigint generated always as identity primary key,
  event text not null check (event in ('started', 'submitted', 'verified', 'dashboard')),
  visitor uuid,
  user_id uuid references auth.users(id) on delete cascade,
  method text check (method in ('email', 'google')),
  created_at timestamptz not null default now()
);
create unique index signup_events_visitor on public.signup_events (event, visitor);
create unique index signup_events_user on public.signup_events (event, user_id);
create index signup_events_recent on public.signup_events (created_at);

alter table public.signup_events enable row level security;
revoke all on public.signup_events from anon, authenticated;
grant select, insert on public.signup_events to service_role;

commit;
