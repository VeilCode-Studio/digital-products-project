-- The Search & SEO app (lib/apps.ts): owners' own search titles, descriptions, share photos, hidden
-- pages and Google Search Console verification. Automatic search data stays on for every store.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo'));

-- Workspaces that already saved search settings keep them: install the app where they're in use.
insert into public.workspace_apps (store_id, app_key)
select distinct store_id, 'seo' from public.storefronts
  where deleted_at is null and (
    jsonb_path_exists(coalesce(site_draft, '{}'::jsonb), '$.** ? (exists(@.seo))')
    or jsonb_path_exists(coalesce(site_published, '{}'::jsonb), '$.** ? (exists(@.seo))')
    or coalesce(site_draft ->> 'googleVerification', site_published ->> 'googleVerification', '') <> ''
  )
union
select distinct store_id, 'seo' from public.products
  where deleted_at is null and jsonb_typeof(page -> 'seo') = 'object'
on conflict do nothing;

commit;
