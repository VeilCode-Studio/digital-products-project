begin;

alter table public.stores alter column support_email set default 'frank@veilcode.studio';
update public.stores set support_email='frank@veilcode.studio'
where lower(trim(support_email)) = 'support' || '@veilcode.studio';

update public.stripe_onboarding_accounts set contact_email='frank@veilcode.studio'
where lower(trim(contact_email)) = 'support' || '@veilcode.studio';

-- Retained brand settings and checkout copies can supply reply-to addresses later.
-- Replace only the retired mailbox; leave other merchant addresses and order data intact.
do $$
declare target record; revision_update text;
begin
  for target in select * from (values
    ('stores','site_draft'),('stores','site_published'),
    ('products','brand'),('products','page'),('products','policies'),('products','preview_draft'),
    ('storefronts','site_draft'),('storefronts','site_published'),('saved_sections','section'),
    ('orders','cart_snapshot'),('orders','physical_snapshot'),('orders','product_snapshot'),
    ('checkouts','cart_snapshot'),('checkouts','physical_snapshot'),('checkouts','product_snapshot'),
    ('cart_downloads','product_snapshot')
  ) as fields(table_name,column_name)
  loop
    revision_update := case when target.table_name in ('products','storefronts') then ', revision=revision+1'
      when target.table_name='stores' then ', site_revision=site_revision+1' else '' end;
    execute format('update public.%I set %I=regexp_replace(%I::text,$1,$2,''gi'')::jsonb%s where %I::text ~* $1',
      target.table_name,target.column_name,target.column_name,revision_update,target.column_name)
      using 'support@veilcode[.]studio','frank@veilcode.studio';
  end loop;
end $$;

commit;
