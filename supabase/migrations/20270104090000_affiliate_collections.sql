-- An affiliate's link can open one of a storefront's collections (lib/affiliates.ts), as short links can.
-- Existing links keep opening what they open now.
alter table public.affiliates
  -- The collection's id inside that storefront's saved design.
  add column collection_id text check (collection_id is null or length(collection_id) between 1 and 100);
