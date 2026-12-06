-- Sales tax and VAT through Stripe Tax (lib/tax.ts): the owner's opt-in, and what each order was charged.
alter table public.stores add column if not exists collect_tax boolean not null default false;
alter table public.orders add column if not exists tax_amount integer
  check (tax_amount is null or (tax_amount >= 0 and tax_amount <= 99999999));
