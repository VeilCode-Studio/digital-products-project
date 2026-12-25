-- Email Automations (lib/email-automations.ts) and each shop's own sending address (lib/email-senders.ts).
-- A shop is one storefront; storefront_id null is the workspace's own shop (standalone products).
-- Only adds tables, two functions and the app's key. Apply to the PREVIEW project first, verify, then production.
begin;

alter table public.workspace_apps drop constraint workspace_apps_app_key_check;
alter table public.workspace_apps add constraint workspace_apps_app_key_check
  check (app_key in ('gift_cards', 'affiliates', 'countdown', 'order_bump', 'seo', 'free_shipping', 'stock_alerts', 'popups', 'printful', 'pinterest', 'email_automations'));

-- Who a shop's marketing emails come from. Nothing is sent unless status is 'verified'.
create table public.email_senders (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid,
  -- The connected website domain it is built on; null once that domain is disconnected, which pauses sending.
  domain_id uuid references public.store_domains(id) on delete set null,
  -- The address part after the @: a subdomain, so the website and any mailbox on the domain are left alone.
  domain text not null unique check (domain = lower(domain) and length(domain) between 4 and 253),
  from_name text not null check (length(from_name) between 1 and 60),
  from_local text not null check (from_local ~ '^[a-z0-9]([a-z0-9._-]{0,38}[a-z0-9])?$'),
  reply_to text not null check (length(reply_to) between 5 and 254),
  postal_address text not null check (length(postal_address) between 10 and 300),
  status text not null default 'pending' check (status in ('pending', 'verified', 'paused')),
  pause_reason text check (pause_reason in ('domain_removed', 'verification_failed', 'reputation')),
  records jsonb not null default '[]'::jsonb check (jsonb_typeof(records) = 'array'),
  -- True when PodStore added the DNS records itself.
  auto_dns boolean not null default false,
  -- The shop's own compartment at Amazon SES, so its reputation and block list stay its own.
  tenant text not null unique,
  checked_at timestamptz,
  verified_at timestamptz,
  paused_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'paused') = (pause_reason is not null)),
  unique nulls not distinct (store_id, storefront_id),
  foreign key (store_id, storefront_id) references public.storefronts(store_id, id) on delete cascade
);

create table public.email_automations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  storefront_id uuid,
  trigger text not null default 'signup' check (trigger in ('signup')),
  enabled boolean not null default false,
  stop_on_purchase boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (store_id, storefront_id, trigger),
  unique (store_id, id),
  foreign key (store_id, storefront_id) references public.storefronts(store_id, id) on delete cascade
);

create table public.email_automation_steps (
  id uuid primary key,
  store_id uuid not null,
  automation_id uuid not null,
  position integer not null check (position between 0 and 19),
  -- After the previous email, or after signing up for the first one.
  delay_minutes integer not null default 0 check (delay_minutes between 0 and 129600),
  subject text not null check (length(subject) between 1 and 150),
  body text not null check (length(body) between 1 and 10000),
  button_label text check (button_label is null or length(button_label) <= 40),
  button_url text check (button_url is null or (length(button_url) <= 500 and button_url like 'https://%')),
  product_id text,
  discount_code text check (discount_code is null or length(discount_code) <= 24),
  -- A digital product whose file this email gives away through a private link.
  file_product_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (store_id, automation_id) references public.email_automations(store_id, id) on delete cascade
);
create index email_automation_steps_order on public.email_automation_steps (automation_id, position);

-- One row per person per automation, for good: it is what stops anyone going through a sequence twice.
create table public.email_enrolments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  automation_id uuid not null,
  subscriber_id uuid not null references public.subscribers(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'finished', 'stopped')),
  stop_reason text check (stop_reason in ('unsubscribed', 'purchased', 'bounced', 'complained')),
  next_send_at timestamptz not null default now(),
  claimed_until timestamptz,
  created_at timestamptz not null default now(),
  unique (automation_id, subscriber_id),
  foreign key (store_id, automation_id) references public.email_automations(store_id, id) on delete cascade
);
create index email_enrolments_due on public.email_enrolments (next_send_at) where status = 'active';
create index email_enrolments_subscriber on public.email_enrolments (subscriber_id);

-- Every marketing email that goes out from a shop's own address. Written before the email is handed over, so
-- the unique keys below make a second copy impossible even if the server stops halfway.
create table public.email_sends (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  sender_id uuid references public.email_senders(id) on delete set null,
  subscriber_id uuid references public.subscribers(id) on delete cascade,
  automation_id uuid references public.email_automations(id) on delete cascade,
  -- Kept without a foreign key: a deleted email still counts as sent.
  step_id uuid,
  campaign_id uuid references public.email_campaigns(id) on delete cascade,
  status text not null default 'sending' check (status in ('sending', 'sent', 'failed', 'bounced', 'complained')),
  message_id text,
  file_product_id text,
  file_token_hash text unique,
  file_downloads integer not null default 0,
  file_expires_at timestamptz,
  created_at timestamptz not null default now(),
  check ((step_id is null) <> (campaign_id is null)),
  unique (step_id, subscriber_id),
  unique (campaign_id, subscriber_id)
);
create index email_sends_sender on public.email_sends (sender_id, created_at);
create index email_sends_automation on public.email_sends (automation_id, step_id);

-- Addresses a workspace must not market to again: they bounced, or the person pressed "spam".
create table public.email_suppressions (
  store_id uuid not null references public.stores(id) on delete cascade,
  email text not null check (email = lower(email)),
  reason text not null check (reason in ('bounced', 'complained')),
  created_at timestamptz not null default now(),
  primary key (store_id, email)
);

alter table public.email_senders enable row level security;
alter table public.email_automations enable row level security;
alter table public.email_automation_steps enable row level security;
alter table public.email_enrolments enable row level security;
alter table public.email_sends enable row level security;
alter table public.email_suppressions enable row level security;
revoke all on public.email_senders, public.email_automations, public.email_automation_steps, public.email_enrolments, public.email_sends, public.email_suppressions from public, anon, authenticated;
grant select, insert, update, delete on public.email_senders, public.email_automations, public.email_automation_steps, public.email_enrolments, public.email_sends, public.email_suppressions to service_role;

-- Replaces an automation's emails in one go, so a save can never leave half a sequence behind.
create function public.save_email_automation(p_store_id uuid, p_automation_id uuid, p_stop_on_purchase boolean, p_steps jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.email_automations set stop_on_purchase = p_stop_on_purchase, updated_at = now()
    where id = p_automation_id and store_id = p_store_id;
  if not found then raise exception 'Automation not found' using errcode = 'P0002'; end if;
  -- An id that belongs to another automation is refused rather than taken over.
  if exists (select 1 from public.email_automation_steps s join jsonb_array_elements(p_steps) x on s.id = (x->>'id')::uuid where s.automation_id <> p_automation_id) then
    raise exception 'Email belongs to another automation' using errcode = '42501';
  end if;
  delete from public.email_automation_steps where automation_id = p_automation_id
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(p_steps) x);
  insert into public.email_automation_steps (id, store_id, automation_id, position, delay_minutes, subject, body, button_label, button_url, product_id, discount_code, file_product_id)
    select (x->>'id')::uuid, p_store_id, p_automation_id, (n - 1)::integer, (x->>'delay_minutes')::integer, x->>'subject', x->>'body',
      x->>'button_label', x->>'button_url', x->>'product_id', x->>'discount_code', x->>'file_product_id'
    from jsonb_array_elements(p_steps) with ordinality t(x, n)
  on conflict (id) do update set position = excluded.position, delay_minutes = excluded.delay_minutes, subject = excluded.subject, body = excluded.body,
    button_label = excluded.button_label, button_url = excluded.button_url, product_id = excluded.product_id, discount_code = excluded.discount_code,
    file_product_id = excluded.file_product_id, updated_at = now();
  -- Look at everyone partway through again: the runner works out their next time from the new delays.
  update public.email_enrolments set next_send_at = now() where automation_id = p_automation_id and status = 'active';
end $$;

-- Hands out people whose next email may be due, a fair share per workspace, and holds them for this run.
create function public.claim_email_enrolments(p_limit integer, p_per_store integer, p_lease_seconds integer)
returns setof public.email_enrolments language sql security definer set search_path = '' as $$
  with due as (
    select e.id, row_number() over (partition by e.store_id order by e.next_send_at) as turn, e.next_send_at
    from public.email_enrolments e
    join public.email_automations a on a.id = e.automation_id and a.enabled
    join public.email_senders s on s.store_id = a.store_id and s.storefront_id is not distinct from a.storefront_id and s.status = 'verified'
    join public.workspace_apps w on w.store_id = a.store_id and w.app_key = 'email_automations'
    where e.status = 'active' and e.next_send_at <= now() and (e.claimed_until is null or e.claimed_until < now())
  ), chosen as (
    select id from due where turn <= p_per_store order by turn, next_send_at limit p_limit
  )
  update public.email_enrolments e set claimed_until = now() + make_interval(secs => p_lease_seconds)
  from chosen where e.id = chosen.id and e.status = 'active' and (e.claimed_until is null or e.claimed_until < now())
  returning e.*;
$$;

-- One counted use of a private file link; no row when it has expired or been used up.
create function public.consume_email_file(p_token_hash text, p_max integer)
returns table (store_id uuid, product_id text) language sql security definer set search_path = '' as $$
  update public.email_sends s set file_downloads = s.file_downloads + 1
  where s.file_token_hash = p_token_hash and s.file_product_id is not null and s.file_downloads < p_max and s.file_expires_at > now()
  returning s.store_id, s.file_product_id;
$$;

revoke all on function public.save_email_automation(uuid, uuid, boolean, jsonb), public.claim_email_enrolments(integer, integer, integer), public.consume_email_file(text, integer) from public, anon, authenticated;
grant execute on function public.save_email_automation(uuid, uuid, boolean, jsonb), public.claim_email_enrolments(integer, integer, integer), public.consume_email_file(text, integer) to service_role;

commit;
