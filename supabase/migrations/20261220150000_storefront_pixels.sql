-- TikTok and Meta pixels for a whole storefront (set on Ads tracking). Single-product stores keep theirs in the brand.
alter table public.storefronts add column if not exists tiktok_pixel_id text;
alter table public.storefronts add column if not exists meta_pixel_id text;
