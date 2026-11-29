begin;
-- Private server-managed stores already have RLS and no anon/authenticated table grants.
-- Progress is derived from real store/product/payment data. Only preferences and finishing are recorded.
alter table public.stores add column onboarding_kind text check (onboarding_kind in ('digital','physical'));
alter table public.stores add column onboarding_completed_at timestamptz;
commit;
