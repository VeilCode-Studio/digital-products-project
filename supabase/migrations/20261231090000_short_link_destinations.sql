-- Short links open a storefront or one of its collections, as well as a product (lib/short-links.ts).
-- On a store's own domain a merchant can use a word another merchant already has on PodStore's address.
-- Existing links keep their word, clicks and sales: they stay on PodStore's address (on_platform = true).
begin;

alter table public.short_links
  add column storefront_id uuid references public.storefronts(id) on delete set null,
  -- The collection's id inside that storefront's saved design.
  add column collection_id text check (collection_id is null or length(collection_id) between 1 and 100),
  -- False when the word belongs to another merchant on PodStore's address, so it works on the store's own domain only.
  add column on_platform boolean not null default true;

alter table public.short_links drop constraint short_links_slug_key;
create unique index short_links_platform_slug_idx on public.short_links (slug) where on_platform;
-- Sales are credited by workspace and word (checkouts.link_slug), so a workspace never has the same word twice.
create unique index short_links_store_slug_idx on public.short_links (store_id, slug);
create index short_links_storefront_idx on public.short_links (storefront_id) where storefront_id is not null;

commit;
