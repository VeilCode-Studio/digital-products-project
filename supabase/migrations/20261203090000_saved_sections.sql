-- Saved homepage blocks (lib/saved-sections.ts): a workspace's own library of blocks, with their words,
-- photos and style, that can be added to any of its storefronts.
begin;

create table public.saved_sections (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  section jsonb not null check (jsonb_typeof(section) = 'object' and pg_column_size(section) < 65536),
  created_at timestamptz not null default now()
);
create index saved_sections_store_created on public.saved_sections (store_id, created_at desc);

alter table public.saved_sections enable row level security;
revoke all on public.saved_sections from public, anon, authenticated;

commit;
