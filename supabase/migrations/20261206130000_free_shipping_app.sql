-- The Free-shipping goal app (lib/apps.ts, lib/free-shipping.ts): free shipping over an amount the
-- owner chooses. Its settings live in the storefront and product page JSON; only the app key is new.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping'));

commit;
