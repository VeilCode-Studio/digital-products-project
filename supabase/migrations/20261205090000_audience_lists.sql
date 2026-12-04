-- Email campaign lists (lib/audience-lists.ts). Subscribers fall on a digital and/or physical product
-- list, worked out when a campaign is written from how they signed up and what they bought or bagged.
-- Two things are stored for that:
--   subscribers.storefront_id  the storefront whose newsletter form they signed up on
--   email_campaigns.audience   which lists a campaign goes to; null is everyone, as before
begin;

alter table public.subscribers add column storefront_id uuid;
-- Deleting a storefront keeps the subscriber and forgets only where they signed up.
alter table public.subscribers add constraint subscribers_storefront_workspace
  foreign key (store_id, storefront_id) references public.storefronts(store_id, id) on delete set null (storefront_id);

alter table public.email_campaigns add column audience jsonb
  check (audience is null or (jsonb_typeof(audience) = 'object' and pg_column_size(audience) < 1024));

-- Sorting subscribers reads a workspace's bag reminders.
create index if not exists checkouts_reminder_email on public.checkouts (store_id, created_at) where reminder_email is not null;

commit;
