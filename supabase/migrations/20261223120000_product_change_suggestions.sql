-- Changes an assistant suggests to a LIVE product (lib/change-suggestions.ts). Nothing here reaches
-- shoppers until the merchant approves it in the admin, which saves it through the editor's own checks.
-- `revision` is the product's when it was suggested: a later save makes the suggestion out of date.
-- Apply to the PREVIEW project first, verify, then production.
begin;

create table public.product_change_suggestions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id text not null references public.products(id) on delete cascade,
  connection_id uuid references public.mcp_connections(id) on delete set null,
  revision integer not null check (revision >= 0),
  document jsonb not null check (jsonb_typeof(document) = 'object'),
  -- What the supplier charges per variant when suggested: {"<variant id>": {"cost": 319, "shipping": 766}}.
  costs jsonb not null default '{}'::jsonb check (jsonb_typeof(costs) = 'object'),
  note text not null default '' check (char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'replaced')),
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
-- One waiting suggestion per product: a newer one replaces it.
create unique index product_change_suggestions_pending on public.product_change_suggestions (product_id) where status = 'pending';
create index product_change_suggestions_store on public.product_change_suggestions (store_id, status, created_at desc);

alter table public.product_change_suggestions enable row level security;
revoke all on public.product_change_suggestions from public, anon, authenticated;
grant select, insert, update, delete on public.product_change_suggestions to service_role;

commit;
