alter table public.stores add column workspace_trial_started_at timestamptz not null default now();
