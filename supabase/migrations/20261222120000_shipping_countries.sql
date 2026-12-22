-- Where a workspace delivers beyond the United States, and who pays (lib/shipping-countries.ts).
-- {"usLive": false, "countries": {"CA": {"free": false}}}. Empty means the United States only, priced by
-- the store's own rates, which is how every existing store behaves.
-- Apply to the PREVIEW project first, verify, then production.
begin;

alter table public.stores add column if not exists shipping_settings jsonb not null default '{}'::jsonb
  check (jsonb_typeof(shipping_settings) = 'object');

commit;
