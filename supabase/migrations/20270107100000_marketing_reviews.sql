-- Published reviews in a shop's marketing (lib/review-marketing.ts): only with the buyer's yes, only from real
-- purchases, and gone everywhere once hidden or withdrawn. Places that show a review keep a reference to it,
-- never its words. Adds columns only; existing reviews have no answer, so none can be used until asked.
begin;

alter table public.reviews
  add column marketing_ok boolean,
  add column marketing_answered_at timestamptz,
  -- A real payment (gift cards included) by someone other than the owner; decided when the review arrives.
  add column verified boolean not null default false;
alter table public.reviews drop constraint reviews_status_check;
alter table public.reviews add constraint reviews_status_check check (status in ('pending', 'approved', 'hidden', 'withdrawn'));
-- A withdrawn review keeps nothing the buyer wrote.
alter table public.reviews add constraint reviews_withdrawn_empty
  check (status <> 'withdrawn' or (title is null and body is null and marketing_ok is not true));
create index reviews_marketing_idx on public.reviews (store_id, created_at desc) where status = 'approved' and marketing_ok and verified;

alter table public.email_campaigns add column review jsonb check (review is null or jsonb_typeof(review) = 'object');
alter table public.email_automation_steps add column review jsonb check (review is null or jsonb_typeof(review) = 'object');

create or replace function public.save_email_automation(p_store_id uuid, p_automation_id uuid, p_stop_on_purchase boolean, p_steps jsonb)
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
  insert into public.email_automation_steps (id, store_id, automation_id, position, delay_minutes, subject, preview_text, body, button_label, button_url, product_id, discount_code, file_product_id, review)
    select (x->>'id')::uuid, p_store_id, p_automation_id, (n - 1)::integer, (x->>'delay_minutes')::integer, x->>'subject', x->>'preview_text', x->>'body',
      x->>'button_label', x->>'button_url', x->>'product_id', x->>'discount_code', x->>'file_product_id', nullif(x->'review', 'null'::jsonb)
    from jsonb_array_elements(p_steps) with ordinality t(x, n)
  on conflict (id) do update set position = excluded.position, delay_minutes = excluded.delay_minutes, subject = excluded.subject, preview_text = excluded.preview_text, body = excluded.body,
    button_label = excluded.button_label, button_url = excluded.button_url, product_id = excluded.product_id, discount_code = excluded.discount_code,
    file_product_id = excluded.file_product_id, review = excluded.review, updated_at = now();
  -- Look at everyone partway through again: the runner works out their next time from the new delays.
  update public.email_enrolments set next_send_at = now() where automation_id = p_automation_id and status = 'active';
end $$;

revoke all on function public.save_email_automation(uuid, uuid, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.save_email_automation(uuid, uuid, boolean, jsonb) to service_role;

commit;
