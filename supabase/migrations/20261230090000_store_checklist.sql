-- One checklist per store (lib/checklist.ts). Almost every step is worked out from real data; this keeps the few
-- a merchant ticks or skips themselves, on their account instead of in one browser.
begin;

create table public.checklist_ticks (
  store_id uuid not null references public.stores(id) on delete cascade,
  -- A storefront or product id; '' counts for every store in the workspace; 'platform' is PodStore's own list.
  scope text not null default '' check (length(scope) <= 100),
  item text not null check (item ~ '^[a-z][a-z-]{0,39}$'),
  state text not null check (state in ('done', 'skipped')),
  ticked_by uuid,
  ticked_at timestamptz not null default now(),
  primary key (store_id, scope, item)
);
alter table public.checklist_ticks enable row level security;
revoke all on public.checklist_ticks from public, anon, authenticated;
grant select, insert, update, delete on public.checklist_ticks to service_role;

-- The last CJ balance PodStore saw on a merchant's own account, in cents, so the checklist needn't wait for CJ.
alter table public.cj_connections
  add column if not exists balance integer,
  add column if not exists balance_at timestamptz;

commit;
